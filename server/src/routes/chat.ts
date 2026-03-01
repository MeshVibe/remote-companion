import { Router } from 'express';
import { streamChatResponse, chatResponse } from '../claude/client.js';
import type { ChatMessage } from '../claude/client.js';
import { logMessage, logError } from '../logging/logger.js';

export const chatRouter = Router();

chatRouter.post('/', async (req, res) => {
  const { messages, stream = true } = req.body as {
    messages?: ChatMessage[];
    stream?: boolean;
  };

  if (!messages || !Array.isArray(messages)) {
    res.status(400).json({ error: 'messages array required' });
    return;
  }

  logMessage('request', { messages });

  try {
    if (stream) {
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');

      // Track client disconnect so we don't write to a dead socket
      let clientDisconnected = false;
      let fullResponse = '';
      req.on('close', () => {
        clientDisconnected = true;
      });

      const abort = await streamChatResponse(messages, (chunk) => {
        if (clientDisconnected || res.writableEnded) return;
        fullResponse += chunk;
        res.write(`data: ${JSON.stringify({ type: 'text', text: chunk })}\n\n`);
      });

      // If client left mid-stream, kill the child process
      if (clientDisconnected) {
        abort();
        logMessage('response', { status: 'client_disconnected', partial: fullResponse });
        return;
      }

      logMessage('response', { text: fullResponse });

      res.write('data: [DONE]\n\n');
      res.end();
    } else {
      const response = await chatResponse(messages);
      logMessage('response', { text: response });
      res.json({ response });
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('Chat error:', message);
    logError(err, { source: 'chat', messages });

    if (!res.headersSent) {
      res.status(500).json({ error: message });
    } else if (!res.writableEnded) {
      res.end();
    }
  }
});
