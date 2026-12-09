import React, { useState, useRef, useEffect } from 'react';
import {
  Mic,
  MicOff,
  PhoneOff,
  Send,
  Volume2,
  X,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Languages
} from 'lucide-react';
import { BRANCHES, USER_ROLES } from '../types/branchesAndRoles';
import { LiveAudioPlayer, LiveMicCapture, describeMicError } from '../utils/liveAudio';
import {
  buildWorkspaceContextSummary,
  executeVoiceToolCall,
  VoiceToolCallbacks,
  VoiceWorkspaceSnapshot,
} from '../utils/liveVoiceTools';
import {
  LiveVoiceMode,
  LiveVoicePersona,
  TRANSLATION_LANGUAGES,
  TranslationLanguageCode,
} from '../utils/liveVoiceConfig';

export interface VoiceCopilotDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  workspace: VoiceWorkspaceSnapshot;
  callbacks: VoiceToolCallbacks;
}

interface TranscriptEntry {
  id: string;
  role: 'user' | 'assistant' | 'action' | 'system';
  text: string;
  timestamp: string;
}

type ConnectionState = 'disconnected' | 'connecting' | 'connected' | 'error';

const VOICE_OPTIONS: Array<{ id: LiveVoicePersona; label: string; tone: string }> = [
  { id: 'Zephyr', label: 'Zephyr', tone: 'Balanced' },
  { id: 'Kore', label: 'Kore', tone: 'Crisp' },
  { id: 'Puck', label: 'Puck', tone: 'Upbeat' },
  { id: 'Charon', label: 'Charon', tone: 'Deep' },
  { id: 'Fenrir', label: 'Fenrir', tone: 'Direct' },
];

const QUICK_PROMPTS_BY_TAB: Record<string, string[]> = {
  sales_orders: [
    'Summarize our sales orders and pending approvals',
    'Open the check scanner',
    'Check SM Supermalls order totals',
  ],
  checks: [
    'Total undeposited checks right now',
    'Prepare Metrobank deposit slip for undeposited checks',
    'Search Pacific Logistics check details',
  ],
  settlement: [
    'Explain the pending BIR Form 2307 matches',
    'Which settlements require 100k Four-Eyes dual approval?',
    'Switch to Operations Manager role',
  ],
  logistics: [
    'Read Trip 081 delivery stops and COD check amounts',
    'Any inter-branch transfers in transit?',
    'Switch branch to General Santos',
  ],
  legacy_bot: [
    'Run a dry-run validation on SM order 0101',
    'Check legacy bot queue count',
  ],
};

export const VoiceCopilotDrawer: React.FC<VoiceCopilotDrawerProps> = ({
  isOpen,
  onClose,
  workspace,
  callbacks,
}) => {
  const [voiceMode, setVoiceMode] = useState<LiveVoiceMode>('copilot');
  const [targetLanguageCode, setTargetLanguageCode] = useState<TranslationLanguageCode>('ceb');
  const [echoTargetLanguage, setEchoTargetLanguage] = useState<boolean>(false);
  const [connectionState, setConnectionState] = useState<ConnectionState>('disconnected');
  const [selectedVoice, setSelectedVoice] = useState<LiveVoicePersona>('Zephyr');
  const [isMicMuted, setIsMicMuted] = useState<boolean>(false);
  const [micAvailable, setMicAvailable] = useState<boolean>(true);
  const [micLevel, setMicLevel] = useState<number>(0);
  const [aiLevel, setAiLevel] = useState<number>(0);
  const [isAiSpeaking, setIsAiSpeaking] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [textInput, setTextInput] = useState<string>('');
  const [entries, setEntries] = useState<TranscriptEntry[]>([]);

  const wsRef = useRef<WebSocket | null>(null);
  const playerRef = useRef<LiveAudioPlayer | null>(null);
  const micRef = useRef<LiveMicCapture | null>(null);
  const workspaceRef = useRef<VoiceWorkspaceSnapshot>(workspace);
  const callbacksRef = useRef<VoiceToolCallbacks>(callbacks);
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);
  const isMutedRef = useRef<boolean>(false);
  const voiceModeRef = useRef<LiveVoiceMode>('copilot');
  const activeUserEntryIdRef = useRef<string | null>(null);
  const activeAiEntryIdRef = useRef<string | null>(null);

  // Keep refs fresh so onaudioprocess and WebSocket callbacks never capture stale closures
  useEffect(() => {
    workspaceRef.current = workspace;
  }, [workspace]);

  useEffect(() => {
    callbacksRef.current = callbacks;
  }, [callbacks]);

  useEffect(() => {
    voiceModeRef.current = voiceMode;
  }, [voiceMode]);

  useEffect(() => {
    isMutedRef.current = isMicMuted;
    micRef.current?.setMuted(isMicMuted);
  }, [isMicMuted]);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [entries]);

  // Sync branch/role updates into an active Co-Pilot Live session automatically
  useEffect(() => {
    if (
      voiceMode !== 'copilot' ||
      connectionState !== 'connected' ||
      !wsRef.current ||
      wsRef.current.readyState !== WebSocket.OPEN
    ) {
      return;
    }
    const branch = BRANCHES[workspace.selectedBranch] || BRANCHES.davao_main;
    const role = USER_ROLES[workspace.currentRole] || USER_ROLES.accountant;
    wsRef.current.send(
      JSON.stringify({
        type: 'contextUpdate',
        branchName: branch.name,
        branchCode: branch.code,
        roleLabel: role.label,
        contextSummary: buildWorkspaceContextSummary(workspace),
      })
    );
  }, [workspace.selectedBranch, workspace.currentRole, workspace.activeTab, connectionState, voiceMode]);

  const appendOrUpdateStreamEntry = (
    role: 'user' | 'assistant',
    chunk: string,
    activeIdRef: React.MutableRefObject<string | null>
  ) => {
    const clean = chunk;
    if (!clean) return;
    setEntries((prev) => {
      if (activeIdRef.current) {
        const idx = prev.findIndex((e) => e.id === activeIdRef.current);
        if (idx !== -1) {
          const updated = [...prev];
          updated[idx] = {
            ...updated[idx],
            text: updated[idx].text + clean,
          };
          return updated;
        }
      }
      const id = `${role}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      activeIdRef.current = id;
      return [
        ...prev,
        {
          id,
          role,
          text: clean.trimStart(),
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ];
    });
  };

  const addEntry = (role: TranscriptEntry['role'], text: string) => {
    setEntries((prev) => [
      ...prev,
      {
        id: `${role}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        role,
        text,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      },
    ]);
  };

  const stopSession = async () => {
    if (micRef.current) {
      await micRef.current.stop();
      micRef.current = null;
    }
    if (playerRef.current) {
      await playerRef.current.close();
      playerRef.current = null;
    }
    if (wsRef.current) {
      if (wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'stop' }));
      }
      wsRef.current.close();
      wsRef.current = null;
    }
    activeUserEntryIdRef.current = null;
    activeAiEntryIdRef.current = null;
    setMicLevel(0);
    setAiLevel(0);
    setIsAiSpeaking(false);
    setConnectionState('disconnected');
  };

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      void stopSession();
    };
  }, []);

  const startSession = async (overridePrompt?: string) => {
    if (connectionState === 'connecting' || connectionState === 'connected') return;

    setErrorMessage(null);
    setConnectionState('connecting');
    setIsMicMuted(false);

    const player = new LiveAudioPlayer({
      onLevel: (lvl) => setAiLevel(lvl),
      onPlayingStateChange: (playing) => setIsAiSpeaking(playing),
    });
    playerRef.current = player;

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${protocol}//${window.location.host}/api/live-voice`);
    wsRef.current = ws;

    ws.onopen = () => {
      const wsSnapshot = workspaceRef.current;
      const branch = BRANCHES[wsSnapshot.selectedBranch] || BRANCHES.davao_main;
      const role = USER_ROLES[wsSnapshot.currentRole] || USER_ROLES.accountant;
      const currentMode = voiceModeRef.current;

      ws.send(
        JSON.stringify(
          currentMode === 'translate'
            ? {
                type: 'start',
                mode: 'translate',
                targetLanguageCode,
                echoTargetLanguage,
              }
            : {
                type: 'start',
                mode: 'copilot',
                voiceName: selectedVoice,
                branchName: branch.name,
                branchCode: branch.code,
                roleLabel: role.label,
                contextSummary: buildWorkspaceContextSummary(wsSnapshot),
              }
        )
      );
    };

    ws.onmessage = async (event) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }

      const type = String(msg.type || '');

      if (type === 'ready') {
        setConnectionState('connected');
        await attachMicrophone(ws, true);

        if (overridePrompt && voiceModeRef.current === 'copilot' && ws.readyState === WebSocket.OPEN) {
          addEntry('user', overridePrompt);
          ws.send(JSON.stringify({ type: 'text', text: overridePrompt }));
        }
      } else if (type === 'audio' && typeof msg.data === 'string') {
        playerRef.current?.enqueueBase64Pcm(msg.data);
      } else if (type === 'interrupted') {
        playerRef.current?.interrupt();
        activeAiEntryIdRef.current = null;
      } else if (type === 'inputTranscript' && typeof msg.text === 'string') {
        activeAiEntryIdRef.current = null;
        appendOrUpdateStreamEntry('user', msg.text, activeUserEntryIdRef);
      } else if (type === 'outputTranscript' && typeof msg.text === 'string') {
        activeUserEntryIdRef.current = null;
        appendOrUpdateStreamEntry('assistant', msg.text, activeAiEntryIdRef);
      } else if (type === 'turnComplete') {
        activeUserEntryIdRef.current = null;
        activeAiEntryIdRef.current = null;
      } else if (type === 'toolCall' && Array.isArray(msg.calls)) {
        const responses = (
          msg.calls as Array<{ id?: string; name: string; args?: Record<string, unknown> }>
        ).map((call) => {
          const outcome = executeVoiceToolCall(
            call.name,
            call.args || {},
            workspaceRef.current,
            callbacksRef.current
          );
          if (outcome.actionSummary) {
            addEntry('action', outcome.actionSummary);
          }
          return {
            id: call.id,
            name: call.name,
            response: outcome.payload,
          };
        });

        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'toolResponse', functionResponses: responses }));
        }
      } else if (type === 'error') {
        setErrorMessage(String(msg.error || 'Voice connection error.'));
        setConnectionState('error');
      } else if (type === 'closed') {
        setConnectionState('disconnected');
      }
    };

    ws.onerror = () => {
      setErrorMessage('WebSocket connection failed. Please retry.');
      setConnectionState('error');
    };

    ws.onclose = () => {
      setConnectionState((prev) => (prev === 'error' ? 'error' : 'disconnected'));
    };
  };

  const attachMicrophone = async (
    targetWs?: WebSocket | null,
    quietNoticeOnInitialConnect = false
  ) => {
    const ws = targetWs ?? wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;

    if (micRef.current) {
      await micRef.current.stop();
      micRef.current = null;
    }

    const mic = new LiveMicCapture();
    micRef.current = mic;
    try {
      await mic.start((base64Pcm, level) => {
        setMicLevel(level);
        if (!isMutedRef.current && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'audio', data: base64Pcm }));
        }
      });
      setMicAvailable(true);
      isMutedRef.current = false;
      setIsMicMuted(false);
      if (!quietNoticeOnInitialConnect) {
        addEntry('system', 'Microphone connected and listening live.');
      }
    } catch (err) {
      setMicAvailable(false);
      isMutedRef.current = true;
      setIsMicMuted(true);
      addEntry('system', describeMicError(err));
    }
  };

  const handleToggleMute = () => {
    const nextMuted = !isMicMuted;
    setIsMicMuted(nextMuted);
    if (nextMuted && wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'audioEnd' }));
      setMicLevel(0);
    }
  };

  const handleSendText = async (promptText?: string) => {
    const content = (promptText ?? textInput).trim();
    if (!content) return;
    if (!promptText) setTextInput('');

    if (connectionState !== 'connected') {
      await startSession(content);
      return;
    }

    if (wsRef.current?.readyState === WebSocket.OPEN) {
      activeUserEntryIdRef.current = null;
      activeAiEntryIdRef.current = null;
      addEntry('user', content);
      wsRef.current.send(JSON.stringify({ type: 'text', text: content }));
    }
  };

  const handleSwitchMode = async (nextMode: LiveVoiceMode) => {
    if (nextMode === voiceMode) return;
    if (connectionState === 'connected' || connectionState === 'connecting') {
      await stopSession();
    }
    setErrorMessage(null);
    voiceModeRef.current = nextMode;
    setVoiceMode(nextMode);
  };

  if (!isOpen) return null;

  const branchInfo = BRANCHES[workspace.selectedBranch] || BRANCHES.davao_main;
  const roleInfo = USER_ROLES[workspace.currentRole] || USER_ROLES.accountant;
  const quickPrompts =
    QUICK_PROMPTS_BY_TAB[workspace.activeTab] || QUICK_PROMPTS_BY_TAB.sales_orders;
  const activeLevel = Math.max(micLevel, aiLevel);
  const selectedLangInfo =
    TRANSLATION_LANGUAGES.find((l) => l.code === targetLanguageCode) || TRANSLATION_LANGUAGES[0];

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40">
      <div
        role="dialog"
        aria-label="Prime Choice Voice Operations Co-Pilot"
        className="w-full max-w-md bg-white h-full border-l border-slate-200 shadow-2xl flex flex-col"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 bg-white space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <span>{branchInfo.name}</span>
                <span aria-hidden="true">·</span>
                <span>{roleInfo.label}</span>
              </div>
              <h2 className="font-display text-lg font-bold text-slate-900 mt-0.5">
                {voiceMode === 'translate'
                  ? 'Field Speech Translator'
                  : 'Voice Operations Co-Pilot'}
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Voice Co-Pilot"
              className="min-w-10 min-h-10 inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-blue-600 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Mode Segmented Control */}
          <div
            role="tablist"
            aria-label="Voice mode selector"
            className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-xl border border-slate-200"
          >
            <button
              type="button"
              role="tab"
              aria-selected={voiceMode === 'copilot'}
              onClick={() => void handleSwitchMode('copilot')}
              className={`min-h-9 px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                voiceMode === 'copilot'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Mic className="w-3.5 h-3.5" />
              <span>Operations Co-Pilot</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={voiceMode === 'translate'}
              onClick={() => void handleSwitchMode('translate')}
              className={`min-h-9 px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                voiceMode === 'translate'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Languages className="w-3.5 h-3.5" />
              <span>Field Translator</span>
            </button>
          </div>
        </div>

        {/* Audio & Session Control Panel */}
        <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-700">
              {connectionState === 'connected' ? (
                <>
                  <span className="w-2 h-2 rounded-full bg-emerald-600" />
                  <span>
                    {isAiSpeaking
                      ? voiceMode === 'translate'
                        ? `Speaking ${selectedLangInfo.label}`
                        : 'Speaking response'
                      : isMicMuted
                      ? 'Connected (Mic muted)'
                      : voiceMode === 'translate'
                      ? `Interpreting -> ${selectedLangInfo.label}`
                      : 'Listening live'}
                  </span>
                </>
              ) : connectionState === 'connecting' ? (
                <span>
                  {voiceMode === 'translate'
                    ? 'Connecting live interpreter...'
                    : 'Connecting voice session...'}
                </span>
              ) : (
                <span className="text-slate-500">Session idle</span>
              )}
            </div>

            {voiceMode === 'copilot' ? (
              <div className="flex items-center gap-2">
                <label htmlFor="live-voice-select" className="text-xs text-slate-500">
                  Voice
                </label>
                <select
                  id="live-voice-select"
                  value={selectedVoice}
                  disabled={connectionState === 'connected' || connectionState === 'connecting'}
                  onChange={(e) => setSelectedVoice(e.target.value as LiveVoicePersona)}
                  className="text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-lg px-2 py-1.5 outline-none focus-visible:ring-2 focus-visible:ring-blue-600 disabled:opacity-60 cursor-pointer"
                >
                  {VOICE_OPTIONS.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.label} ({v.tone})
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <label htmlFor="live-lang-select" className="text-xs text-slate-500">
                  Target
                </label>
                <select
                  id="live-lang-select"
                  value={targetLanguageCode}
                  disabled={connectionState === 'connected' || connectionState === 'connecting'}
                  onChange={(e) =>
                    setTargetLanguageCode(e.target.value as TranslationLanguageCode)
                  }
                  className="text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-lg px-2 py-1.5 outline-none focus-visible:ring-2 focus-visible:ring-blue-600 disabled:opacity-60 cursor-pointer"
                >
                  {TRANSLATION_LANGUAGES.map((lang) => (
                    <option key={lang.code} value={lang.code}>
                      {lang.label}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {voiceMode === 'translate' && (
            <div className="flex items-center justify-between gap-3 text-xs text-slate-600 bg-white border border-slate-200 rounded-xl px-3 py-2">
              <span>{selectedLangInfo.regionHint}</span>
              <label className="inline-flex items-center gap-1.5 font-medium text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={echoTargetLanguage}
                  disabled={connectionState === 'connected' || connectionState === 'connecting'}
                  onChange={(e) => setEchoTargetLanguage(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                />
                <span>Echo target speech</span>
              </label>
            </div>
          )}

          {/* Live Audio Level Bars */}
          <div
            aria-hidden="true"
            className="h-10 bg-white border border-slate-200 rounded-xl px-4 flex items-center justify-between gap-1.5"
          >
            {[0.25, 0.55, 0.85, 1.0, 0.75, 0.95, 0.65, 0.9, 0.5, 0.8, 0.45, 0.3].map(
              (weight, idx) => {
                const heightPct =
                  connectionState === 'connected'
                    ? Math.max(18, Math.min(100, Math.round(18 + activeLevel * 82 * weight)))
                    : 18;
                return (
                  <div
                    key={idx}
                    className={`flex-1 rounded-full transition-all duration-100 ${
                      connectionState === 'connected'
                        ? isAiSpeaking
                          ? 'bg-blue-600'
                          : isMicMuted
                          ? 'bg-slate-300'
                          : 'bg-emerald-600'
                        : 'bg-slate-200'
                    }`}
                    style={{ height: `${heightPct}%` }}
                  />
                );
              }
            )}
          </div>

          {/* Primary Voice Session Buttons */}
          <div className="flex items-center gap-2">
            {connectionState === 'connected' || connectionState === 'connecting' ? (
              <>
                {connectionState === 'connected' && !micAvailable ? (
                  <button
                    type="button"
                    onClick={() => void attachMicrophone(wsRef.current, false)}
                    className="flex-1 min-h-10 px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-2 border bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100 transition-colors cursor-pointer"
                  >
                    <Mic className="w-4 h-4" />
                    <span>Retry Mic</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleToggleMute}
                    disabled={!micAvailable || connectionState === 'connecting'}
                    className={`flex-1 min-h-10 px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-2 border transition-colors cursor-pointer disabled:opacity-50 ${
                      isMicMuted
                        ? 'bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100'
                        : 'bg-white text-slate-800 border-slate-300 hover:bg-slate-100'
                    }`}
                  >
                    {isMicMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                    <span>{isMicMuted ? 'Unmute Mic' : 'Mute Mic'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void stopSession()}
                  className="min-h-10 px-4 py-2 rounded-xl text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <PhoneOff className="w-4 h-4" />
                  <span>End Call</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => void startSession()}
                className="flex-1 min-h-10 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold bg-blue-600 hover:bg-blue-700 text-white inline-flex items-center justify-center gap-2 shadow-xs transition-colors cursor-pointer"
              >
                <Mic className="w-4 h-4" />
                <span>
                  {voiceMode === 'translate'
                    ? `Start Live Translation (${selectedLangInfo.label})`
                    : 'Start Live Voice Session'}
                </span>
              </button>
            )}

            {entries.length > 0 && (
              <button
                type="button"
                onClick={() => setEntries([])}
                title="Clear transcript"
                aria-label="Clear transcript"
                className="min-w-10 min-h-10 inline-flex items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>

          {errorMessage && (
            <div className="flex items-start gap-2 text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl p-3">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMessage}</span>
            </div>
          )}
        </div>

        {/* Conversation Transcript */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3 bg-white">
          {entries.length === 0 ? (
            voiceMode === 'translate' ? (
              <div className="space-y-3 py-2">
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 leading-relaxed space-y-2">
                  <div className="font-semibold text-slate-900">
                    Real-Time Field Dialect Interpreter
                  </div>
                  <p>
                    Speak naturally in Cebuano (Bisaya), Tagalog, or English. Audio is translated
                    live into <strong>{selectedLangInfo.label}</strong> so Davao and GenSan field
                    drivers, warehouse checkers, and Luzon dispatchers stay aligned on COD checks
                    and delivery instructions.
                  </p>
                </div>
                <div className="p-3.5 rounded-xl border border-slate-200 text-xs text-slate-600 space-y-1">
                  <div className="font-semibold text-slate-800">Audio-Only Pipeline</div>
                  <p>
                    Tap <strong>Start Live Translation</strong> above and speak into your
                    microphone. Live transcripts of both the spoken phrase and its translation
                    appear here.
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-4 py-2">
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 leading-relaxed">
                  Ask hands-free questions about Sales Orders, Metrobank/BDO/BPI checks, BIR Form
                  2307 deductions, ₱100k Four-Eyes approvals, or Fleet Delivery COD stops.
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-semibold text-slate-700">
                    Suggested Prompts for This View
                  </div>
                  <div className="space-y-2">
                    {quickPrompts.map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        onClick={() => void handleSendText(prompt)}
                        className="w-full text-left px-3.5 py-2.5 rounded-xl border border-slate-200 hover:border-blue-300 hover:bg-blue-50/50 text-xs font-medium text-slate-800 transition-colors flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <span>{prompt}</span>
                        <Volume2 className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )
          ) : (
            entries.map((entry) => {
              if (entry.role === 'action') {
                return (
                  <div
                    key={entry.id}
                    className="flex items-center gap-2 px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    <span className="font-medium">{entry.text}</span>
                  </div>
                );
              }
              if (entry.role === 'system') {
                return (
                  <div
                    key={entry.id}
                    className="px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900"
                  >
                    {entry.text}
                  </div>
                );
              }
              const isUser = entry.role === 'user';
              const senderLabel =
                voiceMode === 'translate'
                  ? isUser
                    ? 'Heard Speech'
                    : `Translated (${selectedLangInfo.label})`
                  : isUser
                  ? 'You'
                  : 'Voice Co-Pilot';
              return (
                <div
                  key={entry.id}
                  className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                >
                  <div className="text-[11px] text-slate-400 mb-1 flex items-center gap-1.5">
                    <span>{senderLabel}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{entry.timestamp}</span>
                  </div>
                  <div
                    className={`max-w-[88%] px-3.5 py-2.5 rounded-xl text-xs sm:text-sm leading-relaxed ${
                      isUser
                        ? 'bg-blue-600 text-white'
                        : 'bg-slate-100 text-slate-900 border border-slate-200'
                    }`}
                  >
                    {entry.text}
                  </div>
                </div>
              );
            })
          )}
          <div ref={transcriptEndRef} />
        </div>

        {/* Bottom Input Bar: Typed Prompt in Co-Pilot mode, Audio Interpreter note in Translate mode */}
        {voiceMode === 'copilot' ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSendText();
            }}
            className="px-4 py-3 border-t border-slate-200 bg-slate-50 flex items-center gap-2"
          >
            <input
              type="text"
              value={textInput}
              onChange={(e) => setTextInput(e.target.value)}
              placeholder="Speak or type a command (e.g., Total undeposited checks?)..."
              className="flex-1 min-h-10 px-3.5 py-2 text-xs sm:text-sm bg-white border border-slate-300 rounded-xl outline-none focus:border-blue-600 focus-visible:ring-2 focus-visible:ring-blue-600/20 text-slate-900 placeholder:text-slate-400"
            />
            <button
              type="submit"
              disabled={!textInput.trim()}
              aria-label="Send message to Voice Co-Pilot"
              className="min-w-10 min-h-10 px-3.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 text-white inline-flex items-center justify-center transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        ) : (
          <div className="px-4 py-3 border-t border-slate-200 bg-slate-50 text-xs text-slate-600 flex items-center justify-between gap-2">
            <span>Live microphone translation ({selectedLangInfo.label})</span>
            <button
              type="button"
              onClick={() => void handleSwitchMode('copilot')}
              className="font-semibold text-blue-600 hover:text-blue-700 cursor-pointer shrink-0"
            >
              Switch to Co-Pilot
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
