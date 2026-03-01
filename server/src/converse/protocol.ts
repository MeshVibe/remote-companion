import { createInterface } from 'node:readline';

export type OutEvent =
  | { type: 'ready' }
  | { type: 'partial'; text: string }
  | { type: 'final'; text: string }
  | { type: 'turn_done'; text: string; silence_ms: number }
  | { type: 'speaking'; text: string }
  | { type: 'speak_done' }
  | { type: 'claude_response'; text: string; session_id: string }
  | { type: 'error'; message: string };

export type InCommand =
  | { type: 'speak'; text: string }
  | { type: 'cancel' }
  | { type: 'stop' };

export interface ProtocolHandler {
  emit(event: OutEvent): void;
  onCommand(handler: (cmd: InCommand) => void): void;
  close(): void;
}

export function createProtocol(): ProtocolHandler {
  const rl = createInterface({ input: process.stdin });
  let commandHandler: ((cmd: InCommand) => void) | null = null;

  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && parsed.type && commandHandler) {
        commandHandler(parsed as InCommand);
      }
    } catch {
      emit({ type: 'error', message: `Malformed input: ${trimmed.slice(0, 100)}` });
    }
  });

  // Note: don't treat stdin close as stop — process may be running
  // headless (backgrounded) with stdin as /dev/null. Use SIGTERM to stop.

  function emit(event: OutEvent): void {
    process.stdout.write(JSON.stringify(event) + '\n');
  }

  return {
    emit,
    onCommand(handler: (cmd: InCommand) => void) {
      commandHandler = handler;
    },
    close() {
      rl.close();
    },
  };
}
