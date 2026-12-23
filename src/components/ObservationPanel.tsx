import React, { useEffect, useRef, useState } from 'react';
import {
  ExternalLink,
  Globe,
  HeartHandshake,
  Send,
  SlidersHorizontal,
  Trash2,
  Volume2,
} from 'lucide-react';
import type { FeedEntry, ProactivityLevel, VoiceSettings } from '../types/observer';

type FeedFilter = 'all' | 'chat' | 'events';

interface ObservationPanelProps {
  entries: FeedEntry[];
  interimTranscript: string;
  isSpeaking: boolean;
  isSearching: boolean;
  webSearchEnabled: boolean;
  voiceSettings: VoiceSettings;
  availableVoices: SpeechSynthesisVoice[];
  onSendMessage: (text: string) => void;
  onTriggerComfortChat: () => void;
  onToggleWebSearch: () => void;
  onReplaySpeech: (text: string) => void;
  onStopSpeech: () => void;
  onClearLog: () => void;
  onUpdateVoiceSettings: (patch: Partial<VoiceSettings>) => void;
}

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

function roleLabel(entry: FeedEntry): string {
  if (entry.role === 'user') return entry.source === 'voice' ? 'Elder (Voice)' : 'You';
  if (entry.role === 'assistant') return 'Companion';
  if (entry.role === 'alert') return 'Safety Alert';
  if (entry.role === 'observation') {
    return entry.source === 'audio' ? 'Sound Sensor' : 'Room Watch';
  }
  return 'Session';
}

const COMFORT_STARTERS = [
  'Weather in Seattle?',
  'Tell me about green tea',
  'Tell me more',
  'Is the room safe?',
];

export const ObservationPanel: React.FC<ObservationPanelProps> = ({
  entries,
  interimTranscript,
  isSpeaking,
  isSearching,
  webSearchEnabled,
  voiceSettings,
  availableVoices,
  onSendMessage,
  onTriggerComfortChat,
  onToggleWebSearch,
  onReplaySpeech,
  onStopSpeech,
  onClearLog,
  onUpdateVoiceSettings,
}) => {
  const [filter, setFilter] = useState<FeedFilter>('all');
  const [showSettings, setShowSettings] = useState(false);
  const [draft, setDraft] = useState('');
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  const visibleEntries = entries.filter((entry) => {
    if (filter === 'all') return true;
    if (filter === 'chat') return entry.role === 'user' || entry.role === 'assistant';
    return entry.role === 'observation' || entry.role === 'alert' || entry.role === 'system';
  });

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [visibleEntries.length, interimTranscript, isSearching]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed) return;
    onSendMessage(trimmed);
    setDraft('');
  };

  return (
    <aside className="flex flex-col bg-[#111520] border border-[#1E2534] rounded-lg overflow-hidden h-[560px] lg:h-[calc(100vh-116px)] lg:min-h-[580px] lg:max-h-[820px]">
      {/* Panel Header */}
      <div className="px-4 py-3 border-b border-[#1E2534] flex items-center justify-between gap-2 shrink-0">
        <div
          role="group"
          aria-label="Feed filter"
          className="flex items-center gap-1 p-0.5 bg-[#0B0E14] border border-[#1E2534] rounded-md"
        >
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'chat', label: 'Chat' },
              { id: 'events', label: 'Safety Log' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                filter === tab.id
                  ? 'bg-[#1E273B] text-slate-100'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {isSpeaking && (
            <button
              type="button"
              onClick={onStopSpeech}
              className="px-2 py-1 text-xs font-medium text-amber-300 hover:text-amber-200 transition-colors whitespace-nowrap cursor-pointer"
            >
              Stop Voice
            </button>
          )}
          <button
            type="button"
            onClick={onToggleWebSearch}
            aria-pressed={webSearchEnabled}
            title={
              webSearchEnabled
                ? 'Online search enabled for answering questions (camera & mic remain local)'
                : 'Online search disabled (pure offline replies only)'
            }
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
              webSearchEnabled
                ? 'bg-emerald-500/12 border-emerald-500/35 text-emerald-200 hover:bg-emerald-500/20'
                : 'bg-[#0B0E14] border-[#232C3D] text-slate-400 hover:text-slate-200'
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
            <span>{webSearchEnabled ? 'Web On' : 'Web Off'}</span>
          </button>
          <button
            type="button"
            onClick={onTriggerComfortChat}
            title="Start a gentle comfort check-in now"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md text-cyan-200 bg-cyan-500/12 hover:bg-cyan-500/20 border border-cyan-500/30 transition-colors whitespace-nowrap cursor-pointer"
          >
            <HeartHandshake className="w-3.5 h-3.5" />
            <span>Check In</span>
          </button>
          <button
            type="button"
            onClick={() => setShowSettings((s) => !s)}
            aria-expanded={showSettings}
            title="Voice settings"
            aria-label="Voice settings"
            className={`p-1.5 rounded-md transition-colors cursor-pointer ${
              showSettings
                ? 'bg-[#1E273B] text-cyan-200'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onClearLog}
            title="Clear feed"
            aria-label="Clear feed"
            className="p-1.5 text-slate-400 hover:text-slate-200 rounded-md transition-colors cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Collapsible Voice Settings Drawer */}
      {showSettings && (
        <div className="px-4 py-3.5 border-b border-[#1E2534] bg-[#0D111A] space-y-3 shrink-0">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block">
              <span className="block text-xs text-slate-400 mb-1">Companion Voice</span>
              <select
                value={voiceSettings.voiceURI}
                onChange={(e) => onUpdateVoiceSettings({ voiceURI: e.target.value })}
                className="w-full px-2.5 py-1.5 text-xs bg-[#111520] border border-[#232C3D] rounded-md text-slate-200 focus:outline-none focus:border-cyan-500"
              >
                <option value="">Browser Default</option>
                {availableVoices.map((v) => (
                  <option key={v.voiceURI} value={v.voiceURI}>
                    {v.name} ({v.lang})
                  </option>
                ))}
              </select>
            </label>

            <div>
              <span className="block text-xs text-slate-400 mb-1">Chat Warmth Cadence</span>
              <div className="flex items-center gap-1 p-0.5 bg-[#111520] border border-[#232C3D] rounded-md">
                {(['low', 'medium', 'high'] as ProactivityLevel[]).map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => onUpdateVoiceSettings({ proactivity: lvl })}
                    className={`flex-1 py-1 text-xs font-medium rounded capitalize transition-colors cursor-pointer ${
                      voiceSettings.proactivity === lvl
                        ? 'bg-[#1E273B] text-cyan-200'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {lvl}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <label className="block">
            <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
              <span>Speaking Pace (slower is gentler & clearer)</span>
              <span className="font-mono tabular-nums text-slate-300">
                {voiceSettings.rate.toFixed(2)}x
              </span>
            </div>
            <input
              type="range"
              min={0.75}
              max={1.25}
              step={0.05}
              value={voiceSettings.rate}
              onChange={(e) => onUpdateVoiceSettings({ rate: parseFloat(e.target.value) })}
              className="w-full accent-cyan-400 cursor-pointer"
            />
          </label>
        </div>
      )}

      {/* Scrollable Feed */}
      <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
        {visibleEntries.length === 0 && !interimTranscript && (
          <div className="h-full flex flex-col items-center justify-center text-center px-4">
            <p className="text-sm font-medium text-slate-300">Watching quietly</p>
            <p className="mt-1 text-xs text-slate-500 max-w-xs leading-relaxed">
              Stays silent unless you speak, a fall is detected, or a stand-up reminder is due.
            </p>
          </div>
        )}

        {visibleEntries.map((entry) => {
          const isAssistant = entry.role === 'assistant';
          const isUser = entry.role === 'user';
          const isAlert = entry.role === 'alert';
          const isObs = entry.role === 'observation' || entry.role === 'system';

          return (
            <div
              key={entry.id}
              className={`rounded-md px-3 py-2.5 transition-colors ${
                isAlert
                  ? 'bg-[#211216] border border-rose-500/45'
                  : isAssistant
                    ? 'bg-[#161C2B] border border-[#232D42]'
                    : isUser
                      ? 'bg-[#0E131D] border border-[#1E2534]'
                      : 'py-1.5 px-1'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-1.5 text-slate-400 min-w-0">
                  <span
                    className={`font-medium ${
                      isAlert
                        ? 'text-rose-300'
                        : isAssistant
                          ? 'text-cyan-300'
                          : isUser
                            ? 'text-slate-200'
                            : 'text-amber-300/90'
                    }`}
                  >
                    {roleLabel(entry)}
                  </span>
                  <span aria-hidden="true" className="text-slate-600">
                    ·
                  </span>
                  <span className="font-mono tabular-nums text-slate-500">
                    {formatTime(entry.timestamp)}
                  </span>
                </div>

                {(isAssistant || isAlert) && (
                  <button
                    type="button"
                    onClick={() => onReplaySpeech(entry.text)}
                    title="Speak this message aloud"
                    aria-label="Speak message"
                    className="p-1 text-slate-400 hover:text-cyan-300 transition-colors cursor-pointer shrink-0"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <p
                className={`mt-1 leading-relaxed break-words ${
                  isObs ? 'text-xs text-slate-400' : 'text-[15px] text-slate-100'
                }`}
              >
                {entry.text}
              </p>

              {entry.sourceUrl && (
                <a
                  href={entry.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-1.5 inline-flex items-center gap-1 text-[11px] text-cyan-300/90 hover:text-cyan-200 transition-colors"
                >
                  <ExternalLink className="w-3 h-3 shrink-0" />
                  <span className="truncate">{entry.sourceLabel || 'View source'}</span>
                </a>
              )}
            </div>
          );
        })}

        {isSearching && (
          <div className="rounded-md px-3 py-2 bg-[#0E131D] border border-emerald-500/30">
            <div className="text-xs text-emerald-300 font-medium">Searching online...</div>
          </div>
        )}

        {interimTranscript && (
          <div className="rounded-md px-3 py-2 bg-[#0E131D] border border-cyan-500/30">
            <div className="text-xs text-cyan-300 font-medium">Hearing speech...</div>
            <p className="mt-0.5 text-sm text-slate-200">{interimTranscript}</p>
          </div>
        )}

        <div ref={scrollEndRef} />
      </div>

      {/* Warm Conversation Starters & Composer */}
      <div className="p-3.5 border-t border-[#1E2534] bg-[#0D111A] space-y-2.5 shrink-0">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {COMFORT_STARTERS.map((prompt) => (
            <button
              key={prompt}
              type="button"
              onClick={() => onSendMessage(prompt)}
              className="px-2.5 py-1.5 text-xs text-slate-200 hover:text-white bg-[#151B28] hover:bg-[#1D2538] border border-[#232C3D] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {prompt}
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="flex items-center gap-2">
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Ask a question, follow up, or say 'help'..."
            className="flex-1 min-w-0 px-3 py-2 text-sm bg-[#111520] border border-[#232C3D] rounded-md text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500"
          />
          <button
            type="submit"
            disabled={!draft.trim()}
            aria-label="Send message"
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-sm font-medium rounded-md bg-cyan-500 hover:bg-cyan-400 text-slate-950 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Send</span>
          </button>
        </form>
      </div>
    </aside>
  );
};
