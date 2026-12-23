import React, { useRef, useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  Download,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  CapturedFallEvent,
  FallReviewStatus,
  FineTuneMeta,
  TrainingEpochMetric,
} from '../types/observer';

type ReviewFilter = 'unreviewed' | 'false_positive' | 'confirmed_fall' | 'all';

interface FineTuneReviewProps {
  events: CapturedFallEvent[];
  fineTuneMeta: FineTuneMeta | null;
  useFineTunedModel: boolean;
  isFineTuning: boolean;
  trainingMetrics: TrainingEpochMetric[];
  trainingError: string | null;
  cameraActive: boolean;
  onLabelEvent: (id: string, status: FallReviewStatus) => void;
  onDeleteEvent: (id: string) => void;
  onClearAllEvents: () => void;
  onFineTuneNow: (epochs: number) => void;
  onToggleUseFineTuned: () => void;
  onResetToBase: () => void;
  onCaptureCurrentAsFalsePositive: () => void;
  onExportEvents: () => void;
  onImportEvents: (file: File) => void;
  onReturnToMonitor: () => void;
}

export const FineTuneReview: React.FC<FineTuneReviewProps> = ({
  events,
  fineTuneMeta,
  useFineTunedModel,
  isFineTuning,
  trainingMetrics,
  trainingError,
  cameraActive,
  onLabelEvent,
  onDeleteEvent,
  onClearAllEvents,
  onFineTuneNow,
  onToggleUseFineTuned,
  onResetToBase,
  onCaptureCurrentAsFalsePositive,
  onExportEvents,
  onImportEvents,
  onReturnToMonitor,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [filter, setFilter] = useState<ReviewFilter>('all');
  const [epochs, setEpochs] = useState<number>(35);

  const unreviewedCount = events.filter((e) => e.reviewStatus === 'unreviewed').length;
  const falsePositiveCount = events.filter((e) => e.reviewStatus === 'false_positive').length;
  const confirmedFallCount = events.filter((e) => e.reviewStatus === 'confirmed_fall').length;
  const pendingFineTuneCount = events.filter(
    (e) =>
      (e.reviewStatus === 'false_positive' || e.reviewStatus === 'confirmed_fall') &&
      !e.fineTunedAt
  ).length;

  const totalLabeled = falsePositiveCount + confirmedFallCount;
  const canFineTune = totalLabeled > 0 && !isFineTuning;

  const visibleEvents =
    filter === 'all' ? events : events.filter((e) => e.reviewStatus === filter);

  // Build SVG loss & accuracy chart
  const chartW = 360;
  const chartH = 76;
  const maxEp =
    trainingMetrics.length > 0 ? trainingMetrics[trainingMetrics.length - 1].totalEpochs : epochs;
  const lossPoints = trainingMetrics
    .map((m) => {
      const x = ((m.epoch - 1) / Math.max(1, maxEp - 1)) * chartW;
      const y = chartH - (1 - Math.min(1.2, Math.max(0, m.loss)) / 1.2) * (chartH - 12) - 6;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  const accPoints = trainingMetrics
    .map((m) => {
      const x = ((m.epoch - 1) / Math.max(1, maxEp - 1)) * chartW;
      const y = chartH - Math.min(1, Math.max(0, m.accuracy)) * (chartH - 12) - 6;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  const latestMetric =
    trainingMetrics.length > 0 ? trainingMetrics[trainingMetrics.length - 1] : null;

  return (
    <section className="max-w-6xl mx-auto space-y-6 pb-10">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#1E2534] pb-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-100">
            False-Positive Review & Fine-Tuning
          </h1>
          <p className="mt-1 text-sm text-slate-400 max-w-2xl">
            Every time the monitor thinks a fall occurred, it automatically saves the posture
            sequence locally. Mark false alarms below and fine-tune your on-device detector so it
            stops repeating them.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onImportEvents(file);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-[#2A3446] bg-[#111520] hover:bg-[#1A2131] text-slate-200 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Import JSON</span>
          </button>
          <button
            type="button"
            onClick={onExportEvents}
            disabled={events.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-[#2A3446] bg-[#111520] hover:bg-[#1A2131] text-slate-200 disabled:opacity-40 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export JSON</span>
          </button>
          <button
            type="button"
            onClick={onReturnToMonitor}
            className="px-3.5 py-1.5 text-xs font-medium rounded-md bg-cyan-500 hover:bg-cyan-400 text-slate-950 transition-colors whitespace-nowrap cursor-pointer"
          >
            Back to Monitor
          </button>
        </div>
      </div>

      {/* Fine-Tuning Status & Action Console */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Left: Queue Counts & Fine-Tuned Model Status */}
        <div className="lg:col-span-7 bg-[#111520] border border-[#1E2534] rounded-lg p-5 flex flex-col justify-between gap-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 bg-[#0B0E14] border border-[#1E2534] rounded-md divide-y sm:divide-y-0 sm:divide-x divide-[#1E2534]">
            <div className="p-3">
              <div className="text-xs text-slate-400">Needs Review</div>
              <div className="mt-1 text-xl font-mono font-semibold tabular-nums text-amber-300">
                {unreviewedCount}
              </div>
            </div>
            <div className="p-3">
              <div className="text-xs text-slate-400">False Positives</div>
              <div className="mt-1 text-xl font-mono font-semibold tabular-nums text-cyan-300">
                {falsePositiveCount}
              </div>
            </div>
            <div className="p-3">
              <div className="text-xs text-slate-400">Real Falls</div>
              <div className="mt-1 text-xl font-mono font-semibold tabular-nums text-rose-300">
                {confirmedFallCount}
              </div>
            </div>
            <div className="p-3">
              <div className="text-xs text-slate-400">Pending Tune</div>
              <div className="mt-1 text-xl font-mono font-semibold tabular-nums text-slate-100">
                {pendingFineTuneCount}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            {fineTuneMeta ? (
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-1.5 text-xs font-medium text-emerald-300">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Fine-Tuned Model Revision #{fineTuneMeta.revision} saved locally</span>
                </div>
                <div className="text-xs font-mono tabular-nums text-slate-400">
                  Fit {Math.round(fineTuneMeta.accuracy * 100)}% · {fineTuneMeta.falsePositiveEvents}{' '}
                  false positives learned · {fineTuneMeta.totalUserFrames} frames
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-400 leading-relaxed max-w-md">
                Running base fall detector. Label even 1 false alarm below and click{' '}
                <strong className="text-slate-200">Fine-Tune Model</strong> to suppress it without
                losing real-fall sensitivity.
              </p>
            )}

            {fineTuneMeta && (
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={onToggleUseFineTuned}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                    useFineTunedModel
                      ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-200'
                      : 'bg-[#0B0E14] border-[#232C3D] text-slate-300 hover:text-white'
                  }`}
                >
                  {useFineTunedModel ? 'Fine-Tuned: Active' : 'Fine-Tuned: Paused'}
                </button>
                <button
                  type="button"
                  onClick={onResetToBase}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-[#232C3D] text-slate-400 hover:text-rose-300 hover:border-rose-500/40 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset Base</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Right: Trigger Warm-Start Fine-Tuning + Live Curve */}
        <div className="lg:col-span-5 bg-[#111520] border border-[#1E2534] rounded-lg p-5 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-100">Warm-Start Fine-Tuning</h2>
              <p className="mt-0.5 text-xs text-slate-400">
                Carves out false alarms while preserving base fall priors.
              </p>
            </div>
            <div className="flex items-center gap-1 text-xs text-slate-400 shrink-0">
              {[25, 35, 60].map((ep) => (
                <button
                  key={ep}
                  type="button"
                  onClick={() => setEpochs(ep)}
                  className={`px-2 py-1 font-mono rounded transition-colors cursor-pointer ${
                    epochs === ep
                      ? 'bg-[#1E273B] text-cyan-200'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {ep}e
                </button>
              ))}
            </div>
          </div>

          {trainingMetrics.length > 0 && (
            <div className="bg-[#0B0E14] border border-[#1E2534] rounded-md p-2.5 space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                <span className="text-slate-300">
                  Epoch {latestMetric?.epoch ?? 0}/{latestMetric?.totalEpochs ?? epochs}
                </span>
                <div className="flex items-center gap-3">
                  <span className="text-emerald-400">
                    Acc {Math.round((latestMetric?.accuracy ?? 0) * 100)}%
                  </span>
                  <span className="text-amber-300">
                    Loss {(latestMetric?.loss ?? 0).toFixed(3)}
                  </span>
                </div>
              </div>
              <svg viewBox={`0 0 ${chartW} ${chartH}`} className="w-full h-[70px] block">
                <line
                  x1="0"
                  y1={chartH / 2}
                  x2={chartW}
                  y2={chartH / 2}
                  stroke="#1E2534"
                  strokeDasharray="3 3"
                />
                {lossPoints && (
                  <polyline fill="none" stroke="#F59E0B" strokeWidth="1.75" points={lossPoints} />
                )}
                {accPoints && (
                  <polyline fill="none" stroke="#10B981" strokeWidth="2" points={accPoints} />
                )}
              </svg>
            </div>
          )}

          {trainingError && <p className="text-xs text-rose-400 font-medium">{trainingError}</p>}

          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <button
              type="button"
              onClick={onCaptureCurrentAsFalsePositive}
              disabled={!cameraActive || isFineTuning}
              className="px-3 py-2 text-xs font-medium rounded-md border border-[#2A3446] bg-[#0B0E14] hover:bg-[#171E2E] text-slate-200 disabled:opacity-40 transition-colors whitespace-nowrap cursor-pointer"
              title="Save the last 2 seconds of live camera posture directly as a False Positive"
            >
              Save Current Pose as Safe
            </button>

            <button
              type="button"
              onClick={() => onFineTuneNow(epochs)}
              disabled={!canFineTune}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-md bg-cyan-500 hover:bg-cyan-400 text-slate-950 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Cpu className="w-3.5 h-3.5" />
              <span>
                {isFineTuning
                  ? 'Fine-Tuning Locally...'
                  : pendingFineTuneCount > 0
                    ? `Fine-Tune Model (${pendingFineTuneCount} new)`
                    : 'Fine-Tune Model'}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Captured Detection Events Review Queue */}
      <div className="bg-[#111520] border border-[#1E2534] rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-base font-semibold text-slate-100">
              Captured Detection Events ({events.length})
            </h2>
            <div className="flex items-center gap-1 p-0.5 bg-[#0B0E14] border border-[#1E2534] rounded-md overflow-x-auto">
              {(
                [
                  { id: 'all', label: `All (${events.length})` },
                  { id: 'unreviewed', label: `Needs Review (${unreviewedCount})` },
                  { id: 'false_positive', label: `False Positives (${falsePositiveCount})` },
                  { id: 'confirmed_fall', label: `Real Falls (${confirmedFallCount})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                    filter === tab.id
                      ? 'bg-[#1E273B] text-slate-100'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {events.length > 0 && (
            <button
              type="button"
              onClick={onClearAllEvents}
              className="text-xs text-slate-400 hover:text-rose-400 transition-colors cursor-pointer"
            >
              Clear All Events
            </button>
          )}
        </div>

        {visibleEvents.length === 0 ? (
          <div className="py-14 text-center px-4">
            <p className="text-sm font-medium text-slate-300">No captured detection events yet</p>
            <p className="mt-1 text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
              Whenever the live Monitor detects a possible fall, it automatically captures the
              posture sequence and snapshot here so you can mark false positives and fine-tune.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#1E2534]">
            {visibleEvents.map((ev) => {
              const isFP = ev.reviewStatus === 'false_positive';
              const isFall = ev.reviewStatus === 'confirmed_fall';
              const isUnreviewed = ev.reviewStatus === 'unreviewed';

              return (
                <div
                  key={ev.id}
                  className="py-4 first:pt-1 last:pb-1 flex flex-col md:flex-row md:items-center justify-between gap-4"
                >
                  <div className="flex items-start gap-4 min-w-0">
                    {ev.thumbnail ? (
                      <img
                        src={ev.thumbnail}
                        alt={ev.reason}
                        referrerPolicy="no-referrer"
                        className="w-28 aspect-video rounded border border-[#232C3D] object-cover bg-black shrink-0"
                      />
                    ) : (
                      <div className="w-28 aspect-video rounded border border-[#232C3D] bg-[#0B0E14] flex items-center justify-center text-xs font-mono text-slate-500 shrink-0">
                        {ev.frames.length}f
                      </div>
                    )}

                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs font-mono tabular-nums text-slate-400">
                        <span
                          className={`font-sans font-semibold ${
                            isFP
                              ? 'text-cyan-300'
                              : isFall
                                ? 'text-rose-300'
                                : 'text-amber-300'
                          }`}
                        >
                          {isFP
                            ? 'False Positive (Safe)'
                            : isFall
                              ? 'Confirmed Fall'
                              : 'Needs Review'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {new Date(ev.timestamp).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                            second: '2-digit',
                          })}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{ev.frames.length} frames</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {ev.detectorSource === 'fine-tuned' ? 'Fine-tuned' : 'Base'} (
                          {ev.detectorScore}%)
                        </span>
                        {!isUnreviewed && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className={ev.fineTunedAt ? 'text-emerald-400' : 'text-amber-300'}>
                              {ev.fineTunedAt ? 'Applied in model' : 'Pending fine-tune'}
                            </span>
                          </>
                        )}
                      </div>
                      <p className="mt-1 text-sm text-slate-100 leading-snug">{ev.reason}</p>
                    </div>
                  </div>

                  {/* Direct Review Labeling Buttons */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onLabelEvent(ev.id, 'false_positive')}
                      aria-pressed={isFP}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                        isFP
                          ? 'bg-cyan-500/20 border-cyan-400 text-cyan-100'
                          : 'bg-[#0B0E14] border-[#232C3D] text-slate-300 hover:border-cyan-500/50 hover:text-cyan-200'
                      }`}
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>False Positive</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onLabelEvent(ev.id, 'confirmed_fall')}
                      aria-pressed={isFall}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                        isFall
                          ? 'bg-rose-500/20 border-rose-400 text-rose-100'
                          : 'bg-[#0B0E14] border-[#232C3D] text-slate-300 hover:border-rose-500/50 hover:text-rose-200'
                      }`}
                    >
                      <ShieldAlert className="w-3.5 h-3.5" />
                      <span>Real Fall</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onDeleteEvent(ev.id)}
                      aria-label="Delete event"
                      title="Delete captured event"
                      className="p-1.5 text-slate-500 hover:text-rose-400 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
};
