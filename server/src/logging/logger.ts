import { mkdirSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';

const LOG_DIR = join(homedir(), 'mesh-vibe', 'data', 'remote-companion');

mkdirSync(LOG_DIR, { recursive: true });

const MESSAGES_FILE = join(LOG_DIR, 'messages.jsonl');
const ERRORS_FILE = join(LOG_DIR, 'errors.jsonl');
const SERVER_LOG = join(LOG_DIR, 'server.log');

function append(file: string, data: Record<string, unknown>): void {
  try {
    appendFileSync(file, JSON.stringify({ timestamp: new Date().toISOString(), ...data }) + '\n');
  } catch {
    // Silently ignore write failures to avoid cascading errors
  }
}

export function logMessage(type: string, data: Record<string, unknown>): void {
  append(MESSAGES_FILE, { type, ...data });
}

export function logError(error: unknown, context?: Record<string, unknown>): void {
  const message = error instanceof Error ? error.message : String(error);
  const stack = error instanceof Error ? error.stack : undefined;
  append(ERRORS_FILE, { message, stack, ...context });
}

export function logEvent(event: string, data?: Record<string, unknown>): void {
  append(SERVER_LOG, { event, ...data });
}
