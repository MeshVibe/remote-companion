import { readFileSync, writeFileSync, unlinkSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';

const DATA_DIR = join(homedir(), 'mesh-vibe', 'data', 'remote-companion');
const PID_FILE = join(DATA_DIR, 'daemon.json');

export interface DaemonState {
  pid: number;
  startedAt: string;
  port: number;
}

export function writeDaemonState(state: DaemonState): void {
  mkdirSync(DATA_DIR, { recursive: true });
  writeFileSync(PID_FILE, JSON.stringify(state, null, 2));
}

export function readDaemonState(): DaemonState | null {
  try {
    const raw = readFileSync(PID_FILE, 'utf-8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function clearDaemonState(): void {
  try {
    unlinkSync(PID_FILE);
  } catch {
    // Already gone
  }
}

export function isProcessRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}
