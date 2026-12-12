/**
 * GET /api/live-voice  (WebSocket upgrade)
 * Cloudflare Pages Function — replaces the Express + ws liveVoiceBridge.ts
 *
 * Uses Cloudflare's native WebSocket hibernation API (no Durable Objects needed
 * for this proxy pattern). The Worker upgrades the client connection, then
 * opens a matching WebSocket tunnel to the Gemini Live API.
 *
 * Required secrets (Cloudflare dashboard → Settings → Environment Variables):
 *   GEMINI_API_KEY
 *
 * Required compatibility flags in wrangler.toml:
 *   compatibility_flags = ["nodejs_compat", "websocket_compression"]
 */
import { GoogleGenAI, LiveServerMessage } from '@google/genai';
import {
  buildLiveSessionSpec,
  buildLiveSystemInstruction,
  LiveVoiceMode,
} from '../../src/utils/liveVoiceConfig';

interface Env {
  GEMINI_API_KEY: string;
}

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const upgradeHeader = request.headers.get('Upgrade');
  if (!upgradeHeader || upgradeHeader.toLowerCase() !== 'websocket') {
    return new Response('Expected WebSocket upgrade', { status: 426 });
  }

  const apiKey = env.GEMINI_API_KEY;
  if (!apiKey) {
    return new Response(
      JSON.stringify({ type: 'error', error: 'GEMINI_API_KEY is not configured on the server.' }),
      { status: 503, headers: { 'Content-Type': 'application/json' } }
    );
  }

  // Cloudflare WebSocket pair: server ↔ client
  const { 0: clientSocket, 1: serverSocket } = new WebSocketPair();
  serverSocket.accept();

  type LiveSession = Awaited<ReturnType<GoogleGenAI['live']['connect']>>;

  let activeSession: LiveSession | null = null;
  let sessionPromise: Promise<LiveSession> | null = null;
  let sessionMode: LiveVoiceMode = 'copilot';
  let isClosing = false;

  const sendJson = (payload: Record<string, unknown>) => {
    try {
      serverSocket.send(JSON.stringify(payload));
    } catch {
      // ignore send errors after close
    }
  };

  const closeSession = () => {
    isClosing = true;
    sessionPromise = null;
    if (activeSession) {
      try { activeSession.close(); } catch { /* ignore */ }
      activeSession = null;
    }
  };

  serverSocket.addEventListener('message', async (event) => {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(event.data as string);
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

      const spec = buildLiveSessionSpec({
        mode: typeof msg.mode === 'string' ? msg.mode : 'copilot',
        voiceName: typeof msg.voiceName === 'string' ? msg.voiceName : undefined,
        targetLanguageCode: typeof msg.targetLanguageCode === 'string' ? msg.targetLanguageCode : undefined,
        echoTargetLanguage: Boolean(msg.echoTargetLanguage ?? false),
        branchName: typeof msg.branchName === 'string' ? msg.branchName : undefined,
        branchCode: typeof msg.branchCode === 'string' ? msg.branchCode : undefined,
        roleLabel: typeof msg.roleLabel === 'string' ? msg.roleLabel : undefined,
        contextSummary: typeof msg.contextSummary === 'string' ? msg.contextSummary : undefined,
      });
      sessionMode = spec.mode;

      try {
        const ai = new GoogleGenAI({
          apiKey,
          httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
        });

        const connectPromise = ai.live.connect({
          model: spec.model,
          config: spec.config,
          callbacks: {
            onopen: () => { /* ready is sent after await resolves */ },
            onmessage: (message: LiveServerMessage) => {
              const content = message.serverContent;
              if (content?.inputTranscription?.text) {
                sendJson({ type: 'inputTranscript', text: content.inputTranscription.text });
              }
              if (content?.outputTranscription?.text) {
                sendJson({ type: 'outputTranscript', text: content.outputTranscription.text });
              }
              for (const part of content?.modelTurn?.parts ?? []) {
                if (part.inlineData?.data) {
                  sendJson({ type: 'audio', data: part.inlineData.data });
                }
              }
              if (content?.interrupted) sendJson({ type: 'interrupted' });
              if (content?.turnComplete) sendJson({ type: 'turnComplete' });
              if (message.toolCall?.functionCalls?.length) {
                sendJson({
                  type: 'toolCall',
                  calls: message.toolCall.functionCalls.map((fc) => ({
                    id: fc.id, name: fc.name, args: fc.args || {},
                  })),
                });
              }
            },
            onerror: (err: unknown) => {
              if (isClosing) return;
              sendJson({ type: 'error', error: err instanceof Error ? err.message : 'Live API session error.' });
            },
            onclose: () => {
              activeSession = null;
              sessionPromise = null;
              if (!isClosing) sendJson({ type: 'closed' });
            },
          },
        });

        sessionPromise = connectPromise;
        activeSession = await connectPromise;
        if (!isClosing) {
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
        sendJson({ type: 'error', error: err instanceof Error ? err.message : `Failed to connect to Gemini Live.` });
      }
      return;
    }

    if (!sessionPromise) return;

    let session: LiveSession;
    try {
      session = await sessionPromise;
    } catch {
      return;
    }

    if (isClosing) return;

    if (type === 'audio' && typeof msg.data === 'string') {
      session.sendRealtimeInput({ audio: { data: msg.data, mimeType: 'audio/pcm;rate=16000' } });
    } else if (type === 'audioEnd') {
      session.sendRealtimeInput({ audioStreamEnd: true });
    } else if (type === 'text' && typeof msg.text === 'string' && msg.text.trim()) {
      if (sessionMode === 'translate') {
        sendJson({ type: 'error', error: 'Field Translator accepts spoken audio only.' });
        return;
      }
      session.sendRealtimeInput({ text: msg.text.trim() });
    } else if (type === 'toolResponse' && Array.isArray(msg.functionResponses)) {
      if (sessionMode !== 'copilot') return;
      session.sendToolResponse({
        functionResponses: msg.functionResponses as Array<{
          id?: string; name?: string; response?: Record<string, unknown>;
        }>,
      });
    } else if (type === 'contextUpdate') {
      if (sessionMode !== 'copilot') return;
      session.sendContextUpdate({
        systemInstruction: buildLiveSystemInstruction({
          branchName: typeof msg.branchName === 'string' ? msg.branchName : undefined,
          branchCode: typeof msg.branchCode === 'string' ? msg.branchCode : undefined,
          roleLabel: typeof msg.roleLabel === 'string' ? msg.roleLabel : undefined,
          contextSummary: typeof msg.contextSummary === 'string' ? msg.contextSummary : undefined,
        }),
      });
    } else if (type === 'stop') {
      closeSession();
      sendJson({ type: 'closed' });
    }
  });

  serverSocket.addEventListener('close', () => closeSession());
  serverSocket.addEventListener('error', () => closeSession());

  return new Response(null, {
    status: 101,
    webSocket: clientSocket,
  });
};
