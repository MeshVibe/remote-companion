import { spawn } from 'node:child_process';
import { Readable } from 'node:stream';

export interface MicStream {
  stream: Readable;
  kill: () => void;
}

/**
 * Start recording from the microphone using rec (SoX).
 * Outputs 16kHz mono 16-bit signed PCM to stdout.
 * Requires: brew install sox
 */
export function startStream(): MicStream {
  const rec = spawn('rec', [
    '-q',           // quiet
    '-r', '16000',  // 16kHz
    '-c', '1',      // mono
    '-e', 'signed', // signed integer
    '-b', '16',     // 16-bit
    '-t', 'raw',    // raw PCM
    '-',            // stdout
  ], {
    stdio: ['ignore', 'pipe', 'ignore'],
  });

  rec.on('error', () => {
    // rec not found — handled by caller
  });

  return {
    stream: rec.stdout as Readable,
    kill() {
      if (!rec.killed) rec.kill();
    },
  };
}
