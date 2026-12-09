import type { Server as HttpServer, IncomingMessage } from 'http';
import type { Duplex } from 'stream';
import { GoogleGenAI, LiveServerMessage } from '@google/genai';
import { WebSocketServer, WebSocket } from 'ws';
import {
  buildLiveSessionSpec,
  buildLiveSystemInstruction,
  LiveVoiceMode,
} from './src/utils/liveVoiceConfig.ts';

export function attachLiveVoiceWebSocket(httpServer: HttpServer): void {
  const wss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    const reqUrl = req.url || '';
    if (!reqUrl.startsWith('/api/live-voice')) {
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  });

  wss.on('connection', (clientWs: WebSocket) => {
    type LiveSession = Awaited<ReturnType<GoogleGenAI['live']['connect']>>;
    let sessionPromise: Promise<LiveSession> | null = null;
    let activeSession: LiveSession | null = null;
    let sessionMode: LiveVoiceMode = 'copilot';
    let isClosing = false;

    const sendJson = (payload: Record<string, unknown>) => {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    const closeSession = () => {
      isClosing = true;
      sessionPromise = null;
      if (activeSession) {
        try {
          activeSession.close();
        } catch {
          // Ignore close errors
        }
        activeSession = null;
      }
    };

    clientWs.on('message', async (rawData) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(rawData.toString());
      } catch {
        sendJson({ type: 'error', error: 'Invalid JSON frame received.' });
        return;
      }

      const type = String(msg.type || '');

      if (type === 'start') {
        if (activeSession || sessionPromise) {
          closeSession();
          isClosing = false;
        }

        const apiKey = process.env.GEMINI_API_KEY;
        if (!apiKey) {
          sendJson({
            type: 'error',
            error: 'GEMINI_API_KEY is not configured on the server.',
          });
          return;
        }

        const spec = buildLiveSessionSpec({
          mode: typeof msg.mode === 'string' ? msg.mode : 'copilot',
          voiceName: typeof msg.voiceName === 'string' ? msg.voiceName : undefined,
          targetLanguageCode:
            typeof msg.targetLanguageCode === 'string' ? msg.targetLanguageCode : undefined,
          echoTargetLanguage: Boolean(msg.echoTargetLanguage ?? false),
          branchName: typeof msg.branchName === 'string' ? msg.branchName : undefined,
          branchCode: typeof msg.branchCode === 'string' ? msg.branchCode : undefined,
          roleLabel: typeof msg.roleLabel === 'string' ? msg.roleLabel : undefined,
          contextSummary:
            typeof msg.contextSummary === 'string' ? msg.contextSummary : undefined,
        });
        sessionMode = spec.mode;

        try {
          const ai = new GoogleGenAI({
            apiKey,
            httpOptions: {
              headers: {
                'User-Agent': 'aistudio-build',
              },
            },
          });

          const connectPromise = ai.live.connect({
            model: spec.model,
            config: spec.config,
            callbacks: {
              onopen: () => {
                // 'ready' is emitted once ai.live.connect resolves so frames never race sessionPromise
              },
              onmessage: (message: LiveServerMessage) => {
                const content = message.serverContent;

                if (content?.inputTranscription?.text) {
                  sendJson({
                    type: 'inputTranscript',
                    text: content.inputTranscription.text,
                  });
                }

                if (content?.outputTranscription?.text) {
                  sendJson({
                    type: 'outputTranscript',
                    text: content.outputTranscription.text,
                  });
                }

                for (const part of content?.modelTurn?.parts ?? []) {
                  if (part.inlineData?.data) {
                    sendJson({
                      type: 'audio',
                      data: part.inlineData.data,
                    });
                  }
                }

                if (content?.interrupted) {
                  sendJson({ type: 'interrupted' });
                }

                if (content?.turnComplete) {
                  sendJson({ type: 'turnComplete' });
                }

                if (message.toolCall?.functionCalls?.length) {
                  sendJson({
                    type: 'toolCall',
                    calls: message.toolCall.functionCalls.map((fc) => ({
                      id: fc.id,
                      name: fc.name,
                      args: fc.args || {},
                    })),
                  });
                }
              },
              onerror: (err: unknown) => {
                if (isClosing) return;
                const errMsg =
                  err instanceof Error ? err.message : 'Live API session encountered an error.';
                sendJson({ type: 'error', error: errMsg });
              },
              onclose: () => {
                activeSession = null;
                sessionPromise = null;
                if (!isClosing) {
                  sendJson({ type: 'closed' });
                }
              },
            },
          });

          sessionPromise = connectPromise;
          activeSession = await connectPromise;
          if (!isClosing && clientWs.readyState === WebSocket.OPEN) {
            sendJson({
              type: 'ready',
              model: spec.model,
              mode: spec.mode,
              voiceName: spec.voiceName,
              targetLanguageCode: spec.targetLanguageCode,
            });
          }
        } catch (err: unknown) {
          sessionPromise = null;
          activeSession = null;
          const errMsg =
            err instanceof Error ? err.message : `Failed to connect to ${spec.model}.`;
          sendJson({ type: 'error', error: errMsg });
        }
        return;
      }

      if (!sessionPromise) {
        return;
      }

      let session: LiveSession;
      try {
        session = await sessionPromise;
      } catch {
        return;
      }

      if (isClosing) {
        return;
      }

      if (type === 'audio' && typeof msg.data === 'string') {
        session.sendRealtimeInput({
          audio: {
            data: msg.data,
            mimeType: 'audio/pcm;rate=16000',
          },
        });
      } else if (type === 'audioEnd') {
        session.sendRealtimeInput({ audioStreamEnd: true });
      } else if (type === 'text' && typeof msg.text === 'string' && msg.text.trim()) {
        // Translation pipeline only supports 16kHz PCM audio input
        if (sessionMode === 'translate') {
          sendJson({
            type: 'error',
            error:
              'Field Translator accepts spoken audio only. Switch to Operations Co-Pilot for typed queries.',
          });
          return;
        }
        session.sendRealtimeInput({ text: msg.text.trim() });
      } else if (type === 'toolResponse' && Array.isArray(msg.functionResponses)) {
        if (sessionMode !== 'copilot') return;
        session.sendToolResponse({
          functionResponses: msg.functionResponses as Array<{
            id?: string;
            name?: string;
            response?: Record<string, unknown>;
          }>,
        });
      } else if (type === 'contextUpdate') {
        if (sessionMode !== 'copilot') return;
        const updatedInstruction = buildLiveSystemInstruction({
          branchName: typeof msg.branchName === 'string' ? msg.branchName : undefined,
          branchCode: typeof msg.branchCode === 'string' ? msg.branchCode : undefined,
          roleLabel: typeof msg.roleLabel === 'string' ? msg.roleLabel : undefined,
          contextSummary:
            typeof msg.contextSummary === 'string' ? msg.contextSummary : undefined,
        });
        session.sendContextUpdate({ systemInstruction: updatedInstruction });
      } else if (type === 'stop') {
        closeSession();
        sendJson({ type: 'closed' });
      }
    });

    clientWs.on('close', () => {
      closeSession();
    });

    clientWs.on('error', () => {
      closeSession();
    });
  });
}
