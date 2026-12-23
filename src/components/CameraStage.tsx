import React, { useEffect, useRef } from 'react';
import {
  Camera,
  CameraOff,
  Grid3X3,
  HeartHandshake,
  Mic,
  MicOff,
  Scan,
  ShieldAlert,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { NeuralStatus } from '../engines/visionEngine';
import type {
  AudioMetrics,
  FallSensitivity,
  FocusTimerState,
  ObserverMode,
  SafetyAlertStage,
  VisionSnapshot,
} from '../types/observer';

interface CameraStageProps {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  cameraActive: boolean;
  micActive: boolean;
  voiceEnabled: boolean;
  isListening: boolean;
  isSpeaking: boolean;
  speechSupported: boolean;
  permissionError: string | null;
  vision: VisionSnapshot | null;
  audio: AudioMetrics;
  neuralStatus: NeuralStatus;
  neuralEnabled: boolean;
  showBoxes: boolean;
  showMotionGrid: boolean;
  mode: ObserverMode;
  fallSensitivity: FallSensitivity;
  standUpReminderEnabled: boolean;
  standUpReminderMinutes: number;
  alertStage: SafetyAlertStage;
  customModelActive: boolean;
  interimTranscript: string;
  latestReply: string;
  timer: FocusTimerState;
  onStartFull: () => void;
  onStartMicOnly: () => void;
  onToggleCamera: () => void;
  onToggleMic: () => void;
  onToggleVoice: () => void;
  onToggleBoxes: () => void;
  onToggleMotionGrid: () => void;
  onToggleNeural: () => void;
  onCaptureSnapshot: () => void;
  onTestFallCheckIn: () => void;
  onOpenTrainer: () => void;
  onChangeMode: (mode: ObserverMode) => void;
  onStopTimer: () => void;
}

function formatClock(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const CameraStage: React.FC<CameraStageProps> = ({
  videoRef,
  cameraActive,
  micActive,
  voiceEnabled,
  isListening,
  isSpeaking,
  speechSupported,
  permissionError,
  vision,
  audio,
  neuralStatus,
  neuralEnabled,
  showBoxes,
  showMotionGrid,
  mode,
  fallSensitivity,
  standUpReminderEnabled,
  standUpReminderMinutes,
  alertStage,
  customModelActive,
  interimTranscript,
  latestReply,
  timer,
  onStartFull,
  onStartMicOnly,
  onToggleCamera,
  onToggleMic,
  onToggleVoice,
  onToggleBoxes,
  onToggleMotionGrid,
  onToggleNeural,
  onCaptureSnapshot,
  onTestFallCheckIn,
  onOpenTrainer,
  onChangeMode,
  onStopTimer,
}) => {
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const spectrumCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Draw live posture, floor threshold line, and object overlays
  useEffect(() => {
    const canvas = overlayCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    if (!cameraActive || !vision) return;

    // 1. Optional 3x3 motion energy grid
    if (showMotionGrid) {
      const cellW = w / 3;
      const cellH = h / 3;
      ctx.lineWidth = 1;
      for (let i = 0; i < 9; i++) {
        const col = i % 3;
        const row = Math.floor(i / 3);
        const energy = vision.motionGrid[i] ?? 0;
        if (energy > 0.08) {
          ctx.fillStyle = `rgba(6, 182, 212, ${Math.min(0.3, energy * 0.34)})`;
          ctx.fillRect(col * cellW, row * cellH, cellW, cellH);
        }
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.2)';
        ctx.strokeRect(col * cellW, row * cellH, cellW, cellH);
      }
    }

    // 2. Subtle lower-zone fall horizon guide when boxes are visible
    if (showBoxes) {
      const lowZoneY = Math.round(h * 0.66);
      ctx.save();
      ctx.strokeStyle =
        vision.posture === 'possible-fall' || vision.posture === 'horizontal'
          ? 'rgba(244, 63, 94, 0.55)'
          : 'rgba(148, 163, 184, 0.22)';
      ctx.lineWidth = 1;
      ctx.setLineDash([5, 6]);
      ctx.beginPath();
      ctx.moveTo(0, lowZoneY);
      ctx.lineTo(w, lowZoneY);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.font = '500 11px "JetBrains Mono", monospace';
      ctx.fillStyle = 'rgba(148, 163, 184, 0.65)';
      ctx.fillText('LOW / FLOOR ZONE', 12, lowZoneY - 6);
      ctx.restore();

      if (vision.objects.length > 0) {
        for (const obj of vision.objects) {
          const [nx, ny, nw, nh] = obj.bbox;
          const bx = nx * w;
          const by = ny * h;
          const bw = nw * w;
          const bh = nh * h;
          const isPerson = obj.label === 'person';
          const isRisk =
            isPerson && (vision.posture === 'possible-fall' || vision.posture === 'horizontal');
          const accent = isRisk ? '#F43F5E' : isPerson ? '#10B981' : '#F59E0B';

          ctx.strokeStyle = accent;
          ctx.lineWidth = 1.75;
          ctx.strokeRect(bx, by, bw, bh);

          const cLen = Math.min(14, bw * 0.2, bh * 0.2);
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(bx, by + cLen);
          ctx.lineTo(bx, by);
          ctx.lineTo(bx + cLen, by);
          ctx.moveTo(bx + bw - cLen, by);
          ctx.lineTo(bx + bw, by);
          ctx.lineTo(bx + bw, by + cLen);
          ctx.moveTo(bx, by + bh - cLen);
          ctx.lineTo(bx, by + bh);
          ctx.lineTo(bx + cLen, by + bh);
          ctx.moveTo(bx + bw - cLen, by + bh);
          ctx.lineTo(bx + bw, by + bh);
          ctx.lineTo(bx + bw, by + bh - cLen);
          ctx.stroke();

          const labelText = isPerson
            ? `${vision.postureLabel} · ${Math.round(obj.score * 100)}%`
            : `${obj.label} ${Math.round(obj.score * 100)}%`;
          ctx.font = '500 12px "JetBrains Mono", monospace';
          const textW = ctx.measureText(labelText).width;
          const labelY = by > 24 ? by - 22 : by + 4;
          ctx.fillStyle = 'rgba(7, 10, 15, 0.84)';
          ctx.fillRect(bx, labelY, textW + 12, 20);
          ctx.fillStyle = accent;
          ctx.fillText(labelText, bx + 6, labelY + 14);
        }
      } else if (vision.skinBox && !vision.lensCovered) {
        const bx = vision.skinBox.x * w;
        const by = vision.skinBox.y * h;
        const bw = vision.skinBox.w * w;
        const bh = vision.skinBox.h * h;
        ctx.strokeStyle =
          vision.posture === 'horizontal' || vision.posture === 'possible-fall'
            ? 'rgba(244, 63, 94, 0.85)'
            : 'rgba(16, 185, 129, 0.72)';
        ctx.lineWidth = 1.75;
        ctx.setLineDash([6, 4]);
        ctx.strokeRect(bx, by, bw, bh);
        ctx.setLineDash([]);
      }
    }
  }, [cameraActive, vision, showBoxes, showMotionGrid]);

  // Draw 24-bar live audio spectrum
  useEffect(() => {
    const canvas = spectrumCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    const bins = audio.bins;
    const gap = 2;
    const barW = Math.max(2, (w - gap * (bins.length - 1)) / bins.length);

    for (let i = 0; i < bins.length; i++) {
      const val = micActive ? Math.max(0.08, bins[i]) : 0.06;
      const barH = Math.round(val * h);
      ctx.fillStyle =
        micActive && audio.isVoiceActive
          ? '#06B6D4'
          : micActive
            ? '#475569'
            : '#1E2534';
      ctx.fillRect(i * (barW + gap), h - barH, barW, barH);
    }
  }, [audio, micActive]);

  const neuralStatusLabel = !neuralEnabled
    ? 'Person AI off'
    : neuralStatus === 'ready'
      ? 'Person AI active'
      : neuralStatus === 'loading'
        ? 'Loading Person AI...'
        : neuralStatus === 'unavailable'
          ? 'Motion Watch only'
          : 'Person AI standby';

  const lightSafetyNote = !cameraActive
    ? 'Camera off'
    : !vision
      ? 'Measuring...'
      : vision.lighting === 'Dark'
        ? 'Dark · Higher fall risk'
        : vision.lighting === 'Dim'
          ? 'Dim · Consider a lamp'
          : `${vision.lighting} · Safe visibility`;

  const fallStatusColor =
    alertStage === 'alert'
      ? 'text-rose-400'
      : alertStage === 'checking'
        ? 'text-amber-300'
        : cameraActive || micActive
          ? 'text-emerald-400'
          : 'text-slate-400';

  const fallStatusText =
    alertStage === 'alert'
      ? 'Alert Active'
      : alertStage === 'checking'
        ? 'Checking In'
        : cameraActive || micActive
          ? 'Safe Watch'
          : 'Standby';

  return (
    <section className="flex flex-col gap-3 min-w-0">
      {/* Live Camera Viewport */}
      <div
        className={`relative aspect-video w-full bg-[#070A0F] border rounded-lg overflow-hidden transition-colors ${
          alertStage === 'alert'
            ? 'border-rose-500/80'
            : alertStage === 'checking'
              ? 'border-amber-500/70'
              : 'border-[#1E2534]'
        }`}
      >
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className={`w-full h-full object-cover scale-x-[-1] transition-opacity duration-200 ${
            cameraActive ? 'opacity-100' : 'opacity-0'
          }`}
        />
        <canvas
          ref={overlayCanvasRef}
          width={960}
          height={540}
          className="absolute inset-0 w-full h-full pointer-events-none"
        />

        {/* Top optical HUD metadata strip */}
        <div className="absolute top-0 inset-x-0 px-4 py-3 bg-gradient-to-b from-black/75 via-black/35 to-transparent flex items-center justify-between gap-4 pointer-events-none">
          <div className="flex items-center gap-2 text-xs font-mono tabular-nums text-slate-200 truncate">
            <span>{cameraActive ? `${vision?.fps ?? 0} FPS` : 'Camera standby'}</span>
            <span aria-hidden="true" className="text-slate-500">
              ·
            </span>
            <span>{customModelActive ? 'Fine-Tuned Fall Model' : neuralStatusLabel}</span>
            <span aria-hidden="true" className="text-slate-500">
              ·
            </span>
            <span className="text-emerald-300">100% Private Local</span>
          </div>

          {timer.active && (
            <div className="flex items-center gap-2 text-xs font-mono tabular-nums text-amber-300 pointer-events-auto shrink-0">
              <span>
                {timer.label} {formatClock(timer.remainingSeconds)}
              </span>
              <button
                type="button"
                onClick={onStopTimer}
                className="text-slate-300 hover:text-white underline underline-offset-2 cursor-pointer"
              >
                Stop
              </button>
            </div>
          )}
        </div>

        {/* Standby Screen */}
        {!cameraActive && (
          <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-[#080B11]">
            <div className="w-12 h-12 rounded-lg border border-[#232C3D] bg-[#111520] flex items-center justify-center mb-4 text-emerald-400">
              <HeartHandshake className="w-5 h-5" />
            </div>
            <h2 className="text-lg font-semibold text-slate-100 tracking-tight text-balance">
              Local Elder Fall Watch & Comfort Companion
            </h2>
            <p className="mt-1.5 max-w-md text-sm text-slate-400 leading-relaxed">
              Watches quietly for sudden falls, low lighting, or calls for help — and offers
              gentle, comfortable conversation whenever it gets lonely or quiet. Zero cloud or
              backend.
            </p>

            {permissionError && (
              <p className="mt-3 max-w-md text-xs text-rose-400 font-medium">{permissionError}</p>
            )}

            <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={onStartFull}
                className="min-h-[42px] px-5 py-2 text-sm font-semibold rounded-md bg-cyan-500 hover:bg-cyan-400 text-slate-950 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Start Care Watch
              </button>
              <button
                type="button"
                onClick={onStartMicOnly}
                className="min-h-[42px] px-4 py-2 text-sm font-medium rounded-md border border-[#2A3446] bg-[#111520] hover:bg-[#192030] text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {micActive ? 'Voice Listening Active' : 'Start Voice Only'}
              </button>
            </div>
          </div>
        )}

        {/* Bottom Live Subtitles & Companion Reply Scrim */}
        {(cameraActive || interimTranscript || latestReply) && (
          <div className="absolute bottom-0 inset-x-0 px-4 pt-8 pb-3.5 bg-gradient-to-t from-black/85 via-black/50 to-transparent pointer-events-none">
            {interimTranscript ? (
              <p className="text-sm text-cyan-200 font-medium truncate">
                Listening: &ldquo;{interimTranscript}&rdquo;
              </p>
            ) : latestReply ? (
              <p className="text-sm text-slate-100 line-clamp-2 leading-snug">
                {isSpeaking ? 'Speaking: ' : ''}
                {latestReply}
              </p>
            ) : (
              <p className="text-xs text-slate-300 font-mono">
                {micActive && isListening
                  ? 'Watching for falls & listening — say "help" anytime, or chat whenever you like'
                  : micActive && !speechSupported
                    ? 'Acoustic thud watch active — use the chat panel on the right to talk'
                    : 'Fall watch active — turn on Microphone for voice check-ins and comfort chat'}
              </p>
            )}
          </div>
        )}
      </div>

      {/* Instrument Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 bg-[#111520] border border-[#1E2534] rounded-lg">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={onToggleCamera}
            aria-pressed={cameraActive}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              cameraActive
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200 hover:bg-emerald-500/20'
                : 'bg-[#0B0E14] border-[#232C3D] text-slate-300 hover:text-white hover:border-slate-600'
            }`}
          >
            {cameraActive ? <Camera className="w-3.5 h-3.5" /> : <CameraOff className="w-3.5 h-3.5" />}
            <span>{cameraActive ? 'Camera On' : 'Camera Off'}</span>
          </button>

          <button
            type="button"
            onClick={onToggleMic}
            aria-pressed={micActive}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              micActive
                ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-200 hover:bg-cyan-500/20'
                : 'bg-[#0B0E14] border-[#232C3D] text-slate-300 hover:text-white hover:border-slate-600'
            }`}
          >
            {micActive ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
            <span>{micActive ? (isListening ? 'Listening' : 'Mic On') : 'Mic Off'}</span>
          </button>

          <button
            type="button"
            onClick={onToggleVoice}
            aria-pressed={voiceEnabled}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              voiceEnabled
                ? 'bg-[#171E2E] border-[#2A3548] text-slate-100 hover:bg-[#1E273B]'
                : 'bg-[#0B0E14] border-[#232C3D] text-slate-400 hover:text-slate-200'
            }`}
          >
            {voiceEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            <span>{voiceEnabled ? 'Voice On' : 'Muted'}</span>
          </button>

          <span aria-hidden="true" className="h-4 w-px bg-[#232C3D] mx-1 hidden sm:inline-block" />

          <button
            type="button"
            onClick={onToggleBoxes}
            aria-pressed={showBoxes}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showBoxes ? 'bg-[#1B2333] text-slate-100' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Scan className="w-3.5 h-3.5" />
            <span>Zones</span>
          </button>

          <button
            type="button"
            onClick={onToggleMotionGrid}
            aria-pressed={showMotionGrid}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showMotionGrid ? 'bg-[#1B2333] text-slate-100' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Grid3X3 className="w-3.5 h-3.5" />
            <span>Motion</span>
          </button>

          <button
            type="button"
            onClick={onToggleNeural}
            aria-pressed={neuralEnabled}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              neuralEnabled ? 'bg-[#1B2333] text-amber-300' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Person AI</span>
          </button>

          <button
            type="button"
            onClick={onCaptureSnapshot}
            disabled={!cameraActive}
            className="px-2.5 py-1.5 text-xs font-medium rounded-md text-slate-200 bg-[#171E2E] hover:bg-[#222C42] disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Snapshot
          </button>

          <button
            type="button"
            onClick={onTestFallCheckIn}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-amber-500/35 bg-amber-500/10 hover:bg-amber-500/20 text-amber-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            title="Safely test the fall check-in countdown and voice prompt"
          >
            <ShieldAlert className="w-3.5 h-3.5" />
            <span>Test Fall</span>
          </button>
        </div>

        {/* Elder Care Mode Selector */}
        <div
          role="group"
          aria-label="Care mode"
          className="flex items-center gap-1 p-0.5 bg-[#0B0E14] border border-[#1E2534] rounded-md"
        >
          {(
            [
              { id: 'care', label: 'Care & Chat' },
              { id: 'safety', label: 'Safety Watch' },
              { id: 'comfort', label: 'Comfort Chat' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onChangeMode(item.id)}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                mode === item.id
                  ? 'bg-[#1E273B] text-cyan-200'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* 4-Column Elder Safety & Comfort Telemetry Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 bg-[#111520] border border-[#1E2534] rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-[#1E2534]">
        {/* Metric 1: Posture & Stillness Timer */}
        <div className="p-3.5 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-slate-400">Posture & Still</span>
            <span className="text-[11px] font-mono tabular-nums text-slate-400">
              {cameraActive ? `${vision?.motionPercent ?? 0}% mot` : '--'}
            </span>
          </div>
          <div className="mt-1 text-base font-semibold text-slate-100 truncate">
            {cameraActive ? vision?.postureLabel ?? 'Initializing' : 'Standby'}
          </div>
          <div
            className={`mt-1 text-xs font-mono tabular-nums truncate ${
              cameraActive &&
              standUpReminderEnabled &&
              vision &&
              vision.sedentarySeconds >= standUpReminderMinutes * 60
                ? 'text-emerald-300'
                : 'text-slate-400'
            }`}
          >
            {!cameraActive
              ? 'Camera off'
              : vision && vision.presence !== 'away'
                ? standUpReminderEnabled
                  ? `Still ${formatClock(vision.sedentarySeconds)} / ${standUpReminderMinutes}m`
                  : `Still ${formatClock(vision.sedentarySeconds)} · Off`
                : 'No one in view'}
          </div>
        </div>

        {/* Metric 2: Fall Watch Status */}
        <div className="p-3.5 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-slate-400">Fall Watch</span>
            <button
              type="button"
              onClick={onOpenTrainer}
              className="text-[11px] font-medium text-cyan-300 hover:text-cyan-200 transition-colors cursor-pointer"
            >
              Fine-Tune
            </button>
          </div>
          <div className={`mt-1 text-base font-semibold truncate ${fallStatusColor}`}>
            {fallStatusText}
          </div>
          <div className="mt-1 text-xs font-mono tabular-nums text-slate-400 truncate">
            {customModelActive ? 'Fine-Tuned' : `Base (${fallSensitivity})`} · Down{' '}
            {cameraActive ? `${vision?.fallRiskScore ?? 0}%` : '--'}
          </div>
        </div>

        {/* Metric 3: Room Lighting Safety */}
        <div className="p-3.5 min-w-0">
          <div className="text-xs text-slate-400">Room Light</div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="text-xl font-mono font-semibold tabular-nums text-slate-100">
              {cameraActive ? `${vision?.brightness ?? 0}` : '--'}
            </span>
            <span className="text-xs font-mono text-slate-500">%</span>
          </div>
          <div
            className={`mt-1 text-xs truncate ${
              cameraActive && vision?.lighting === 'Dark' ? 'text-amber-300' : 'text-slate-400'
            }`}
          >
            {lightSafetyNote}
          </div>
        </div>

        {/* Metric 4: Audio & Quiet Alone Timer */}
        <div className="p-3.5 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-slate-400">Sound & Quiet</span>
            <span className="text-xs font-mono tabular-nums text-slate-400">
              {micActive ? `${audio.db} dB` : '-- dB'}
            </span>
          </div>
          <div className="mt-1.5">
            <canvas
              ref={spectrumCanvasRef}
              width={160}
              height={22}
              className="w-full h-[22px] block"
            />
          </div>
          <div className="mt-1 text-xs font-mono tabular-nums text-slate-400 truncate">
            {cameraActive && vision && vision.presence !== 'away'
              ? `Quiet ${formatClock(vision.quietAloneSeconds)}`
              : micActive
                ? audio.isVoiceActive
                  ? 'Voice heard'
                  : 'Room quiet'
                : 'Mic off'}
          </div>
        </div>
      </div>
    </section>
  );
};
