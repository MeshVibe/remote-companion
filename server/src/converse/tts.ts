import { spawn, ChildProcess } from 'node:child_process';

let current: ChildProcess | null = null;
let speechRate = 200; // words per minute (macOS default ~175-200)

export function setRate(wpm: number): void {
  speechRate = wpm;
}

/**
 * Speak text using the macOS `say` command.
 * Resolves when speech finishes (or is cancelled).
 */
export function speakText(text: string): Promise<void> {
  return new Promise<void>((resolve) => {
    cancelSpeech();

    const child = spawn('say', ['-r', String(speechRate), text], {
      stdio: 'ignore',
    });

    current = child;

    child.on('close', () => {
      if (current === child) current = null;
      resolve();
    });

    child.on('error', () => {
      if (current === child) current = null;
      resolve();
    });
  });
}

/**
 * Cancel any in-progress speech immediately.
 */
export function cancelSpeech(): void {
  if (current && !current.killed) {
    current.kill('SIGKILL');
    current = null;
  }
}
