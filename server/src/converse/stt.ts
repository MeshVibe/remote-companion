import speech from '@google-cloud/speech';

export interface SttCallbacks {
  onPartial: (text: string) => void;
  onFinal: (text: string) => void;
  onError: (err: Error) => void;
}

export interface SttStream {
  write: (chunk: Buffer) => void;
  restart: () => void;
  stop: () => void;
}

/**
 * Create a streaming STT session with Google Cloud Speech-to-Text.
 * Auto-reconnects when the stream times out (~305s limit).
 * Requires GOOGLE_APPLICATION_CREDENTIALS or gcloud auth.
 */
export function createSttStream(
  language: string,
  callbacks: SttCallbacks,
): SttStream {
  const client = new speech.SpeechClient();
  let stream: ReturnType<typeof client.streamingRecognize> | null = null;
  let stopped = false;

  function start() {
    if (stopped) return;

    stream = client.streamingRecognize({
      config: {
        encoding: 'LINEAR16',
        sampleRateHertz: 16000,
        languageCode: language,
        enableAutomaticPunctuation: true,
      },
      interimResults: true,
    });

    stream.on('data', (response: speech.protos.google.cloud.speech.v1.IStreamingRecognizeResponse) => {
      const result = response.results?.[0];
      if (!result?.alternatives?.[0]) return;
      const transcript = result.alternatives[0].transcript ?? '';
      if (!transcript) return;

      if (result.isFinal) {
        callbacks.onFinal(transcript);
      } else {
        callbacks.onPartial(transcript);
      }
    });

    stream.on('error', (err: Error) => {
      if (stopped) return;
      // OutOfRange = stream timeout, just reconnect
      if (err.message?.includes('OutOfRange') || err.message?.includes('exceeds')) {
        start();
      } else {
        callbacks.onError(err);
        start();
      }
    });

    stream.on('end', () => {
      if (!stopped) start();
    });
  }

  start();

  return {
    write(chunk: Buffer) {
      if (!stream || stopped) return;
      try {
        stream.write(chunk);
      } catch {
        // Stream broken, restart
        start();
      }
    },
    restart() {
      if (stopped) return;
      if (stream) {
        try { stream.end(); } catch { /* ignore */ }
        stream = null;
      }
      start();
    },
    stop() {
      stopped = true;
      if (stream) {
        try { stream.end(); } catch { /* ignore */ }
      }
      client.close().catch(() => {});
    },
  };
}
