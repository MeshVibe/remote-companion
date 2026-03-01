#!/usr/bin/env node

import { Command } from 'commander';
import { execSync, spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import {
  writeDaemonState,
  readDaemonState,
  clearDaemonState,
  isProcessRunning,
} from './utils/daemon.js';
import { installSkill } from './templates/skill.md.js';
import { createConverseSession } from './converse/session.js';

const program = new Command();

program
  .name('voice-vibe')
  .description('Remote Companion — voice conversations and Claude API relay')
  .version('0.1.0');

program
  .command('start')
  .description('Start the companion server')
  .option('-b, --background', 'Run in background')
  .action(async (opts) => {
    const existing = readDaemonState();
    if (existing && isProcessRunning(existing.pid)) {
      console.log(`Server already running (PID ${existing.pid}, port ${existing.port})`);
      return;
    }

    if (!process.env['CLAUDE_SERVER_API_KEY']) {
      try {
        const key = execSync('vault get claude-server-api-key', { encoding: 'utf-8' }).trim();
        if (key) process.env['CLAUDE_SERVER_API_KEY'] = key;
      } catch {
        // vault key not set — server runs without auth
      }
    }

    if (opts.background) {
      const serverPath = new URL('./server.js', import.meta.url).pathname;
      const child = spawn(process.argv[0], [serverPath], {
        detached: true,
        stdio: 'ignore',
        env: { ...process.env },
      });
      child.unref();
      const port = parseInt(process.env['PORT'] ?? '3001', 10);
      writeDaemonState({ pid: child.pid!, startedAt: new Date().toISOString(), port });
      console.log(`Server started in background (PID ${child.pid}, port ${port})`);
      return;
    }

    // Foreground: just import and run the server directly
    const port = parseInt(process.env['PORT'] ?? '3001', 10);
    writeDaemonState({ pid: process.pid, startedAt: new Date().toISOString(), port });

    const shutdown = () => {
      clearDaemonState();
      process.exit(0);
    };
    process.on('SIGTERM', shutdown);
    process.on('SIGINT', shutdown);

    // Import the server module to start it
    await import('./server.js');
  });

program
  .command('stop')
  .description('Stop the running companion server')
  .action(() => {
    const state = readDaemonState();

    if (!state) {
      console.log('No server state found. Is the server running?');
      return;
    }

    if (!isProcessRunning(state.pid)) {
      console.log(`Server (PID ${state.pid}) is not running. Cleaning up stale state.`);
      clearDaemonState();
      return;
    }

    try {
      process.kill(state.pid, 'SIGTERM');
      console.log(`Sent SIGTERM to server (PID ${state.pid})`);
    } catch (err) {
      console.error('Failed to stop server:', (err as Error).message);
    }

    clearDaemonState();
  });

program
  .command('status')
  .description('Show server status')
  .action(() => {
    const state = readDaemonState();

    if (state && isProcessRunning(state.pid)) {
      console.log(`Server: running (PID ${state.pid}, port ${state.port}, started ${state.startedAt})`);
    } else if (state) {
      console.log(`Server: not running (stale PID ${state.pid})`);
      clearDaemonState();
    } else {
      console.log('Server: not running');
    }
  });

program
  .command('logs')
  .description('Show recent logs')
  .option('-e, --errors', 'Show errors only')
  .option('-n, --lines <n>', 'Number of lines to show', '20')
  .action((opts) => {
    const dataDir = join(homedir(), 'mesh-vibe', 'data', 'remote-companion');
    const file = opts.errors ? 'errors.jsonl' : 'server.log';
    const filePath = join(dataDir, file);
    const count = parseInt(opts.lines, 10);

    try {
      const content = readFileSync(filePath, 'utf-8');
      const lines = content.trim().split('\n');
      const tail = lines.slice(-count);
      for (const line of tail) {
        try {
          const entry = JSON.parse(line);
          const ts = entry.timestamp?.slice(11, 19) ?? '';
          if (opts.errors) {
            console.log(`${ts}  ${entry.message}${entry.stack ? '\n' + entry.stack : ''}`);
          } else {
            console.log(`${ts}  [${entry.event}]  ${JSON.stringify(entry, ['event', 'timestamp'], 0).length > 0 ? Object.keys(entry).filter(k => k !== 'timestamp' && k !== 'event').map(k => `${k}=${JSON.stringify(entry[k])}`).join(' ') : ''}`);
          }
        } catch {
          console.log(line);
        }
      }
    } catch {
      console.log(`No log file found at ${filePath}`);
    }
  });

program
  .command('init')
  .description('Install Claude Code skill')
  .action(() => {
    installSkill();
    console.log('Installed skill to ~/.claude/skills/remote-companion/SKILL.md');
  });

program
  .command('converse')
  .description('Start a persistent voice conversation session (JSON Lines on stdin/stdout)')
  .option('-l, --language <code>', 'STT language code', 'en-US')
  .option('-a, --auto', 'Auto-respond via Claude on each turn', false)
  .option('-s, --silence-timeout <ms>', 'Silence duration (ms) to detect end of turn', '2000')
  .option('--system-prompt <prompt>', 'System prompt for Claude (--auto mode)')
  .option('-r, --rate <wpm>', 'TTS speech rate in words per minute', '220')
  .option('--dangerously-skip-permissions', 'Pass --dangerously-skip-permissions to Claude (--auto mode)')
  .action((opts) => {
    const session = createConverseSession({
      language: opts.language,
      auto: opts.auto,
      silenceTimeout: parseInt(opts.silenceTimeout, 10),
      systemPrompt: opts.systemPrompt,
      rate: parseInt(opts.rate, 10),
      dangerouslySkipPermissions: opts.dangerouslySkipPermissions ?? false,
    });
    session.start();
  });

program.parse();
