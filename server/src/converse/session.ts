import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createProtocol, type InCommand } from './protocol.js';
import { startStream } from './audio.js';
import { createSttStream } from './stt.js';
import { speakText, cancelSpeech, setRate } from './tts.js';

type State = 'LISTENING' | 'SPEAKING';

/** Strip markdown, URLs, source blocks, and other non-speech content */
function cleanForSpeech(text: string): string {
  return text
    .replace(/\n*sources:[\s\S]*/i, '')         // remove Sources block and everything after
    .replace(/```[\s\S]*?```/g, '')              // code blocks
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')    // [text](url) → text
    .replace(/https?:\/\/\S+/g, '')             // bare URLs
    .replace(/[*_~`#>]/g, '')                    // markdown formatting
    .replace(/\n{2,}/g, '. ')                    // paragraph breaks → pause
    .replace(/\n/g, ' ')                         // newlines → space
    .replace(/\s{2,}/g, ' ')                     // collapse whitespace
    .trim();
}

export interface ConverseOptions {
  language: string;
  auto: boolean;
  silenceTimeout: number;
  systemPrompt?: string;
  rate?: number;
  dangerouslySkipPermissions?: boolean;
}

export function createConverseSession(options: ConverseOptions) {
  const protocol = createProtocol();
  const sessionId = randomUUID().slice(0, 8);

  if (options.rate) setRate(options.rate);

  let state: State = 'LISTENING';
  let turnBuffer = '';
  let silenceTimer: ReturnType<typeof setTimeout> | null = null;
  let guardTimer: ReturnType<typeof setTimeout> | null = null;
  let speakGen = 0; // generation counter for overlapping speak/cancel
  let sttMuted = false; // true = don't pipe audio to STT (self-voice suppression)
  const transcript: Array<{ role: 'user' | 'assistant'; text: string }> = [];

  // --- Audio capture ---
  const mic = startStream();

  // --- Speech-to-text ---
  const stt = createSttStream(options.language, {
    onPartial(text) {
      if (state !== 'LISTENING') return;
      protocol.emit({ type: 'partial', text });
    },
    onFinal(text) {
      if (state !== 'LISTENING') return;
      protocol.emit({ type: 'final', text });
      turnBuffer += (turnBuffer ? ' ' : '') + text;
      resetSilenceTimer();
    },
    onError(err) {
      protocol.emit({ type: 'error', message: `STT: ${err.message}` });
    },
  });

  // Pipe mic audio to STT (muted during TTS to suppress self-voice)
  mic.stream.on('data', (chunk: Buffer) => {
    if (!sttMuted) stt.write(chunk);
  });

  // --- Turn detection ---
  function resetSilenceTimer() {
    if (silenceTimer) clearTimeout(silenceTimer);
    silenceTimer = setTimeout(() => {
      if (!turnBuffer || state !== 'LISTENING') return;
      const text = turnBuffer.trim();
      turnBuffer = '';
      protocol.emit({ type: 'turn_done', text, silence_ms: options.silenceTimeout });

      if (options.auto) {
        handleAutoResponse(text);
      }
    }, options.silenceTimeout);
  }

  // --- Cancel current speech (barge-in via signal or command) ---
  function cancelCurrentSpeech() {
    if (state !== 'SPEAKING') return;
    speakGen++;
    cancelSpeech();
    if (guardTimer) clearTimeout(guardTimer);
    protocol.emit({ type: 'speak_done' });
    // Brief guard to flush residual TTS audio from mic/STT pipeline
    sttMuted = true;
    stt.restart();
    guardTimer = setTimeout(() => {
      sttMuted = false;
      state = 'LISTENING';
      turnBuffer = '';
    }, 600);
  }

  // --- SIGUSR1 = cancel speech (barge-in from another terminal) ---
  process.on('SIGUSR1', () => {
    process.stderr.write('[barge-in] SIGUSR1 received\n');
    cancelCurrentSpeech();
  });

  // --- Auto mode ---
  async function handleAutoResponse(text: string) {
    try {
      transcript.push({ role: 'user', text });
      process.stderr.write(`\n--- You ---\n${text}\n---\n\n`);
      const response = await askClaude(transcript, options.systemPrompt, options.dangerouslySkipPermissions);
      transcript.push({ role: 'assistant', text: response });
      protocol.emit({ type: 'claude_response', text: response, session_id: sessionId });
      process.stderr.write(`\n--- Claude ---\n${response}\n---\n\n`);
      doSpeak(response);
    } catch (err) {
      protocol.emit({ type: 'error', message: `Claude: ${(err as Error).message}` });
    }
  }

  // --- TTS with generation tracking ---
  async function doSpeak(text: string) {
    speakGen++;
    const gen = speakGen;

    cancelSpeech();
    state = 'SPEAKING';
    sttMuted = true;
    stt.restart();
    if (silenceTimer) clearTimeout(silenceTimer);
    if (guardTimer) clearTimeout(guardTimer);
    turnBuffer = '';

    const spoken = cleanForSpeech(text);
    protocol.emit({ type: 'speaking', text: spoken });

    try {
      await speakText(spoken);
    } catch {
      // expected on cancel / barge-in
    }

    // Stale generation — a newer speak or cancel superseded us
    if (gen !== speakGen) return;

    protocol.emit({ type: 'speak_done' });

    // Mute STT briefly + restart stream to flush self-voice residue
    sttMuted = true;
    stt.restart();
    guardTimer = setTimeout(() => {
      if (gen !== speakGen) return;
      sttMuted = false;
      state = 'LISTENING';
      turnBuffer = '';
    }, 800);
  }

  // --- Stdin command handler ---
  protocol.onCommand((cmd: InCommand) => {
    switch (cmd.type) {
      case 'speak':
        doSpeak(cmd.text);
        break;

      case 'cancel':
        cancelCurrentSpeech();
        break;

      case 'stop':
        cleanup();
        break;
    }
  });

  // --- Cleanup ---
  function cleanup() {
    if (silenceTimer) clearTimeout(silenceTimer);
    if (guardTimer) clearTimeout(guardTimer);
    cancelSpeech();
    stt.stop();
    mic.kill();
    protocol.close();
    process.exit(0);
  }

  process.on('SIGINT', cleanup);
  process.on('SIGTERM', cleanup);

  return {
    start() {
      process.stderr.write(`[voice-vibe] PID ${process.pid} — send SIGUSR1 to cancel speech\n`);
      protocol.emit({ type: 'ready' });
      doSpeak('Voice-vibe activated.');
    },
  };
}

// --- Claude integration (async via spawn, keeps event loop alive) ---
function askClaude(
  transcript: Array<{ role: 'user' | 'assistant'; text: string }>,
  systemPrompt?: string,
  dangerouslySkipPermissions?: boolean,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const prompt = transcript
      .map((t) => `${t.role === 'user' ? 'Human' : 'Assistant'}: ${t.text}`)
      .join('\n\n');

    const args = ['-p', prompt];
    if (systemPrompt) {
      args.push('--system-prompt', systemPrompt);
    }
    if (dangerouslySkipPermissions) {
      args.push('--dangerously-skip-permissions');
    }

    const env = { ...process.env };
    delete env['CLAUDECODE'];

    const child = spawn('claude', args, {
      stdio: ['ignore', 'pipe', 'inherit'],
      env,
    });

    let stdout = '';
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString();
    });

    child.on('close', (code) => {
      if (code === 0 || code === null) {
        resolve(stdout.trim());
      } else {
        reject(new Error(`claude exited with code ${code}`));
      }
    });

    child.on('error', (err) => {
      reject(new Error(`Failed to spawn claude: ${err.message}`));
    });
  });
}
