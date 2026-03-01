import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';

const SKILL_CONTENT = `---
name: remote-companion
description: Manage the Remote Companion server and voice conversations. Use for start/stop server, check status, view logs, or have persistent voice conversations via the converse command.
---

# Remote Companion — Voice Conversations & Claude API Relay

Remote Companion provides chat streaming, push messages, WebSocket support, and persistent voice conversations.

## CLI commands

- \`voice-vibe start\` — start the server (foreground)
- \`voice-vibe start -b\` — start the server in background
- \`voice-vibe stop\` — stop the running server
- \`voice-vibe status\` — show server status (running/stopped, PID, port)
- \`voice-vibe logs\` — tail recent server logs
- \`voice-vibe logs --errors\` — show recent errors
- \`voice-vibe init\` — install this Claude Code skill
- \`voice-vibe converse\` — start a persistent voice conversation (see below)

## voice-vibe converse

A single long-running process that keeps the mic open and communicates via JSON Lines on stdin/stdout. No polling, no process respawning.

### Usage

\`\`\`bash
voice-vibe converse                              # Claude Code drives via stdin/stdout
voice-vibe converse --auto                       # Self-contained, auto-responds via Claude
voice-vibe converse --language pt-BR             # Portuguese
voice-vibe converse --silence-timeout 1500       # Faster turn detection
voice-vibe converse --system-prompt "You are..." # Custom prompt (for --auto mode)
\`\`\`

### Stdout Events (voice-vibe -> Claude Code)

\`\`\`jsonl
{"type":"ready"}
{"type":"partial","text":"I was think"}
{"type":"final","text":"I was thinking about that."}
{"type":"turn_done","text":"I was thinking about that. And I agree.","silence_ms":2000}
{"type":"speaking","text":"Hello, how can I help?"}
{"type":"speak_done"}
{"type":"error","message":"STT reconnect failed"}
\`\`\`

- \`ready\` — mic + STT initialized, session is live
- \`partial\` — interim STT (user still talking), display only
- \`final\` — one utterance chunk finalized by GCP VAD
- \`turn_done\` — user finished speaking (silence after last final). **This is the actionable event.**
- \`speaking\` / \`speak_done\` — TTS playback lifecycle
- \`error\` — non-fatal, session continues

### Stdin Commands (Claude Code -> voice-vibe)

\`\`\`jsonl
{"type":"speak","text":"Hello, how can I help?"}
{"type":"cancel"}
{"type":"stop"}
\`\`\`

- \`speak\` — synthesize and play text via TTS
- \`cancel\` — interrupt current TTS immediately
- \`stop\` — graceful shutdown

### How to Drive a Conversation

\`\`\`
1. Spawn: voice-vibe converse --silence-timeout 2000
2. Read stdout, parse JSON lines
3. Wait for {"type":"ready"}
4. Send greeting: {"type":"speak","text":"Hi! What would you like to talk about?"}
5. Wait for {"type":"speak_done"}
6. LOOP:
   a. Wait for {"type":"turn_done","text":"..."}
   b. Process user speech (send to Claude, etc.)
   c. Send: {"type":"speak","text":"<response>"}
   d. Wait for {"type":"speak_done"}
   e. Go to (a)
7. Send: {"type":"stop"}
\`\`\`

## Configuration

- \`PORT\` env var — server port (default: 3001)
- \`HOST\` env var — bind address (default: 0.0.0.0)
- \`CLAUDE_SERVER_API_KEY\` env var — optional API key for auth
- \`GOOGLE_APPLICATION_CREDENTIALS\` env var — path to GCP service account key (for STT)

## Prerequisites

- \`sox\` — audio recording (\`brew install sox\`)
- Google Cloud Speech-to-Text credentials

## Data directory

Logs are written to \`~/mesh-vibe/data/remote-companion/\`:
- \`messages.jsonl\` — all chat messages
- \`errors.jsonl\` — all errors
- \`server.log\` — server events
`;

export function installSkill(): void {
  const skillDir = join(homedir(), '.claude', 'skills', 'remote-companion');
  mkdirSync(skillDir, { recursive: true });
  writeFileSync(join(skillDir, 'SKILL.md'), SKILL_CONTENT, 'utf-8');
}
