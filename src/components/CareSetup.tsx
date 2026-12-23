import React, { useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Footprints,
  HeartHandshake,
  RefreshCw,
  ShieldAlert,
  Upload,
} from 'lucide-react';
import type { NeuralStatus } from '../engines/visionEngine';
import type { CaregiverConfig, FallSensitivity, FineTuneMeta } from '../types/observer';

const COCO_SSD_BASE_URL =
  'https://storage.googleapis.com/tfjs-models/savedmodel/ssdlite_mobilenet_v2/';

const COCO_SSD_FILES = [
  { name: 'model.json', note: 'Graph topology & manifest' },
  { name: 'group1-shard1of5', note: 'Weights shard 1/5' },
  { name: 'group1-shard2of5', note: 'Weights shard 2/5' },
  { name: 'group1-shard3of5', note: 'Weights shard 3/5' },
  { name: 'group1-shard4of5', note: 'Weights shard 4/5' },
  { name: 'group1-shard5of5', note: 'Weights shard 5/5' },
] as const;

interface CareSetupProps {
  config: CaregiverConfig;
  neuralStatus: NeuralStatus;
  fineTuneMeta: FineTuneMeta | null;
  modelNotice: { type: 'ok' | 'error'; text: string } | null;
  onChange: (patch: Partial<CaregiverConfig>) => void;
  onReloadPersonModel: () => void;
  onDownloadFallBundle: () => void;
  onDownloadFallTfjs: () => void;
  onImportFallBundleFile: (file: File) => void;
  onLoadFallBundleUrl: () => void;
  onTestFallCheckIn: () => void;
  onTestStandUpReminder: () => void;
  onTestComfortCheckIn: () => void;
  onReturnToMonitor: () => void;
}

export const CareSetup: React.FC<CareSetupProps> = ({
  config,
  neuralStatus,
  fineTuneMeta,
  modelNotice,
  onChange,
  onReloadPersonModel,
  onDownloadFallBundle,
  onDownloadFallTfjs,
  onImportFallBundleFile,
  onLoadFallBundleUrl,
  onTestFallCheckIn,
  onTestStandUpReminder,
  onTestComfortCheckIn,
  onReturnToMonitor,
}) => {
  const modelFileInputRef = useRef<HTMLInputElement | null>(null);
  const [copiedCurl, setCopiedCurl] = useState(false);

  const handleCopyCurl = async () => {
    const lines = [
      'mkdir -p public/models/ssdlite_mobilenet_v2',
      ...COCO_SSD_FILES.map(
        (f) =>
          `curl -L "${COCO_SSD_BASE_URL}${f.name}" -o "public/models/ssdlite_mobilenet_v2/${f.name}"`
      ),
    ].join('\n');
    try {
      await navigator.clipboard.writeText(lines);
      setCopiedCurl(true);
      window.setTimeout(() => setCopiedCurl(false), 2000);
    } catch {
      // clipboard unavailable in restricted iframe
    }
  };

  return (
    <section className="max-w-4xl mx-auto space-y-6 pb-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#1E2534] pb-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-100">
            Care & Safety Setup
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Personalize fall watch sensitivity, caregiver emergency details, gentle chat intervals,
            and local on-device model files.
          </p>
        </div>

        <button
          type="button"
          onClick={onReturnToMonitor}
          className="px-4 py-2 text-xs font-medium rounded-md bg-cyan-500 hover:bg-cyan-400 text-slate-950 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          Back to Monitor
        </button>
      </div>

      {/* Household & Caregiver Contact */}
      <div className="bg-[#111520] border border-[#1E2534] rounded-lg p-5 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-slate-100">Elder & Caregiver Contact</h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Used for warm personal greetings and displayed immediately if a fall alert escalates.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="block">
            <span className="block text-xs font-medium text-slate-300 mb-1.5">
              Elder&apos;s Preferred Name
            </span>
            <input
              type="text"
              value={config.elderName}
              onChange={(e) => onChange({ elderName: e.target.value })}
              placeholder="e.g., Grandma Margaret or Arthur"
              className="w-full px-3 py-2 text-sm bg-[#0B0E14] border border-[#232C3D] rounded-md text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500"
            />
          </label>

          <label className="block">
            <span className="block text-xs font-medium text-slate-300 mb-1.5">
              Primary Caregiver Name
            </span>
            <input
              type="text"
              value={config.caregiverName}
              onChange={(e) => onChange({ caregiverName: e.target.value })}
              placeholder="e.g., Sarah Lin"
              className="w-full px-3 py-2 text-sm bg-[#0B0E14] border border-[#232C3D] rounded-md text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500"
            />
          </label>

          <label className="block">
            <span className="block text-xs font-medium text-slate-300 mb-1.5">Relationship</span>
            <input
              type="text"
              value={config.caregiverRelation}
              onChange={(e) => onChange({ caregiverRelation: e.target.value })}
              placeholder="e.g., Daughter, Son, Neighbor"
              className="w-full px-3 py-2 text-sm bg-[#0B0E14] border border-[#232C3D] rounded-md text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500"
            />
          </label>

          <label className="block">
            <span className="block text-xs font-medium text-slate-300 mb-1.5">
              Caregiver Phone Number
            </span>
            <input
              type="tel"
              value={config.caregiverPhone}
              onChange={(e) => onChange({ caregiverPhone: e.target.value })}
              placeholder="e.g., +1 555-0192"
              className="w-full px-3 py-2 text-sm font-mono bg-[#0B0E14] border border-[#232C3D] rounded-md text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500"
            />
          </label>
        </div>

        <label className="block">
          <span className="block text-xs font-medium text-slate-300 mb-1.5">
            Important Care Notes (displayed on emergency banner)
          </span>
          <input
            type="text"
            value={config.careNotes}
            onChange={(e) => onChange({ careNotes: e.target.value })}
            placeholder="e.g., Uses walker in hallway, mild blood pressure medication at 8 PM"
            className="w-full px-3 py-2 text-sm bg-[#0B0E14] border border-[#232C3D] rounded-md text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500"
          />
        </label>
      </div>

      {/* Fall Detection & Comfort Timing */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <div className="bg-[#111520] border border-[#1E2534] rounded-lg p-5 space-y-4">
          <h2 className="text-base font-semibold text-slate-100">Fall Watch Sensitivity</h2>
          <p className="text-xs text-slate-400 leading-relaxed">
            Combines sudden downward vertical drop, horizontal posture geometry, post-drop
            stillness, and heavy low-frequency thud sounds locally.
          </p>

          <div>
            <span className="block text-xs font-medium text-slate-300 mb-1.5">
              Detection Sensitivity
            </span>
            <div className="flex items-center gap-1 p-1 bg-[#0B0E14] border border-[#232C3D] rounded-md">
              {(['low', 'balanced', 'high'] as FallSensitivity[]).map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => onChange({ fallSensitivity: lvl })}
                  className={`flex-1 py-1.5 text-xs font-medium rounded capitalize transition-colors cursor-pointer ${
                    config.fallSensitivity === lvl
                      ? 'bg-[#1E273B] text-cyan-200'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {lvl}
                </button>
              ))}
            </div>
          </div>

          <div>
            <span className="block text-xs font-medium text-slate-300 mb-1.5">
              Check-In Countdown Before Alert Chime
            </span>
            <div className="flex items-center gap-1 p-1 bg-[#0B0E14] border border-[#232C3D] rounded-md">
              {[15, 30, 45, 60].map((sec) => (
                <button
                  key={sec}
                  type="button"
                  onClick={() => onChange({ countdownDuration: sec })}
                  className={`flex-1 py-1.5 text-xs font-mono tabular-nums font-medium rounded transition-colors cursor-pointer ${
                    config.countdownDuration === sec
                      ? 'bg-[#1E273B] text-cyan-200'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {sec}s
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="bg-[#111520] border border-[#1E2534] rounded-lg p-5 space-y-4">
          <h2 className="text-base font-semibold text-slate-100">Comfortable Chat Check-Ins</h2>
          <p className="text-xs text-slate-400 leading-relaxed">
            When the elder is sitting quietly in view without conversation for this duration,
            LocalSight gently checks in to offer warm chat, a story, or calm breathing.
          </p>

          <div>
            <span className="block text-xs font-medium text-slate-300 mb-1.5">
              Quiet Period Before Gentle Check-In
            </span>
            <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#0B0E14] border border-[#232C3D] rounded-md">
              {[
                { mins: 1, label: '1 min (Quick Demo)' },
                { mins: 5, label: '5 minutes' },
                { mins: 15, label: '15 minutes' },
                { mins: 30, label: '30 minutes' },
              ].map((opt) => (
                <button
                  key={opt.mins}
                  type="button"
                  onClick={() => onChange({ checkInMinutes: opt.mins })}
                  className={`py-1.5 px-2 text-xs font-medium rounded transition-colors cursor-pointer ${
                    config.checkInMinutes === opt.mins
                      ? 'bg-[#1E273B] text-cyan-200'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="pt-2 border-t border-[#1E2534] flex items-center justify-between gap-3">
            <div>
              <div className="text-xs font-medium text-slate-200">Online Question Lookup</div>
              <p className="mt-0.5 text-[11px] text-slate-400">
                Looks up facts, weather, and definitions directly from the browser (Wikipedia,
                Open-Meteo, Dictionary). Camera and audio never leave your device.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={config.webSearchEnabled}
              onClick={() => onChange({ webSearchEnabled: !config.webSearchEnabled })}
              className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                config.webSearchEnabled
                  ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-200'
                  : 'bg-[#0B0E14] border-[#232C3D] text-slate-400 hover:text-slate-200'
              }`}
            >
              {config.webSearchEnabled ? 'Web: On' : 'Web: Off'}
            </button>
          </div>
        </div>
      </div>

      {/* Stillness & Stand-Up Reminder */}
      <div className="bg-[#111520] border border-[#1E2534] rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Stillness &amp; Stand-Up Reminder
            </h2>
            <p className="mt-0.5 text-xs text-slate-400 leading-relaxed max-w-2xl">
              Tracks how long the elder stays seated in one spot (ignoring small hand or head
              movements) and gently reminds them to stand up and stretch. Resets automatically once
              they stand up or walk away.
            </p>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={config.standUpReminderEnabled}
            onClick={() => onChange({ standUpReminderEnabled: !config.standUpReminderEnabled })}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              config.standUpReminderEnabled
                ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-200'
                : 'bg-[#0B0E14] border-[#232C3D] text-slate-400 hover:text-slate-200'
            }`}
          >
            {config.standUpReminderEnabled ? 'Reminder: Active' : 'Reminder: Off'}
          </button>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-end gap-4">
          <div className="flex-1 min-w-0">
            <span className="block text-xs font-medium text-slate-300 mb-1.5">
              Remind to Stand Up After Sitting Still For
            </span>
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-1 p-1 bg-[#0B0E14] border border-[#232C3D] rounded-md">
              {[
                { mins: 1, label: '1m Demo' },
                { mins: 15, label: '15 min' },
                { mins: 20, label: '20 min' },
                { mins: 30, label: '30 min' },
                { mins: 45, label: '45 min' },
                { mins: 60, label: '60 min' },
              ].map((opt) => (
                <button
                  key={opt.mins}
                  type="button"
                  disabled={!config.standUpReminderEnabled}
                  onClick={() => onChange({ standUpReminderMinutes: opt.mins })}
                  className={`py-1.5 px-2 text-xs font-mono tabular-nums font-medium rounded transition-colors disabled:opacity-40 cursor-pointer ${
                    config.standUpReminderMinutes === opt.mins
                      ? 'bg-[#1E273B] text-cyan-200'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <label className="w-full sm:w-36 shrink-0 block">
            <span className="block text-xs font-medium text-slate-300 mb-1.5">
              Custom (minutes)
            </span>
            <input
              type="number"
              min={1}
              max={180}
              disabled={!config.standUpReminderEnabled}
              value={config.standUpReminderMinutes}
              onChange={(e) => {
                const v = parseInt(e.target.value, 10);
                if (!Number.isNaN(v)) {
                  onChange({ standUpReminderMinutes: Math.max(1, Math.min(180, v)) });
                }
              }}
              className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-[#0B0E14] border border-[#232C3D] rounded-md text-slate-100 disabled:opacity-40 focus:outline-none focus:border-cyan-500"
            />
          </label>
        </div>
      </div>

      {/* On-Device Models & Downloads */}
      <div className="bg-[#111520] border border-[#1E2534] rounded-lg p-5 space-y-5">
        <div>
          <h2 className="text-base font-semibold text-slate-100">
            On-Device Models & Downloads
          </h2>
          <p className="mt-0.5 text-xs text-slate-400 leading-relaxed">
            Download the required TensorFlow.js model files to self-host in GitHub (for example in{' '}
            <span className="font-mono text-slate-300">public/models/</span>), or load your own
            trained model files below.
          </p>
        </div>

        {modelNotice && (
          <p
            className={`text-xs font-medium ${
              modelNotice.type === 'error' ? 'text-rose-400' : 'text-emerald-300'
            }`}
          >
            {modelNotice.text}
          </p>
        )}

        {/* 1. Person Detector (COCO-SSD lite_mobilenet_v2) */}
        <div className="bg-[#0B0E14] border border-[#1E2534] rounded-md p-4 space-y-3.5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2 text-sm font-medium text-slate-100">
                <span>1. Person Detector · COCO-SSD (ssdlite_mobilenet_v2)</span>
                <span className="text-xs font-mono tabular-nums text-slate-400">~6 MB</span>
              </div>
              <p className="mt-0.5 text-xs text-slate-400">
                All 6 files below must stay in the same folder when self-hosted in GitHub. Status:{' '}
                <span className="font-mono text-slate-200">{neuralStatus}</span>.
              </p>
            </div>

            <button
              type="button"
              onClick={() => void handleCopyCurl()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-[#2A3446] bg-[#111520] hover:bg-[#1A2131] text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copiedCurl ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Copied curl script</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy curl commands</span>
                </>
              )}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {COCO_SSD_FILES.map((file) => (
              <a
                key={file.name}
                href={`${COCO_SSD_BASE_URL}${file.name}`}
                download={file.name}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-between gap-2 px-3 py-2 rounded border border-[#1E2534] bg-[#111520] hover:border-cyan-500/50 hover:text-cyan-200 text-slate-200 transition-colors"
              >
                <div className="min-w-0">
                  <div className="text-xs font-mono truncate">{file.name}</div>
                  <div className="text-[11px] text-slate-500 truncate">{file.note}</div>
                </div>
                <ExternalLink className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              </a>
            ))}
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-2.5 pt-1">
            <label className="flex-1 min-w-0 block">
              <span className="block text-xs font-medium text-slate-300 mb-1">
                Self-Hosted / Custom Person Model URL (leave blank for default CDN)
              </span>
              <input
                type="url"
                value={config.customPersonModelUrl ?? ''}
                onChange={(e) => onChange({ customPersonModelUrl: e.target.value })}
                placeholder="e.g., /models/ssdlite_mobilenet_v2/model.json or GitHub Pages URL"
                className="w-full px-3 py-2 text-xs font-mono bg-[#111520] border border-[#232C3D] rounded-md text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500"
              />
            </label>
            <button
              type="button"
              onClick={onReloadPersonModel}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md border border-[#2A3446] bg-[#111520] hover:bg-[#1A2131] text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Reload Detector</span>
            </button>
          </div>
        </div>

        {/* 2. Fine-Tuned Fall Classifier */}
        <div className="bg-[#0B0E14] border border-[#1E2534] rounded-md p-4 space-y-3.5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2 text-sm font-medium text-slate-100">
                <span>2. Fine-Tuned Fall Classifier (18-feature TF.js model)</span>
                <span className="text-xs font-mono tabular-nums text-slate-400">~5–10 KB</span>
              </div>
              <p className="mt-0.5 text-xs text-slate-400">
                {fineTuneMeta
                  ? `Revision #${fineTuneMeta.revision} active (${Math.round(
                      fineTuneMeta.accuracy * 100
                    )}% fit, ${fineTuneMeta.falsePositiveEvents} false positives learned). Export to store in GitHub or share across devices.`
                  : 'Not yet fine-tuned on this device. Fine-tune in the Fine-Tune tab to enable downloads, or load an existing model bundle below.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onDownloadFallBundle}
              disabled={!fineTuneMeta}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-cyan-500/40 bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download Bundle (.json)</span>
            </button>

            <button
              type="button"
              onClick={onDownloadFallTfjs}
              disabled={!fineTuneMeta}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-[#2A3446] bg-[#111520] hover:bg-[#1A2131] text-slate-200 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download TF.js (model.json + .bin)</span>
            </button>

            <input
              ref={modelFileInputRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onImportFallBundleFile(file);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => modelFileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-[#2A3446] bg-[#111520] hover:bg-[#1A2131] text-slate-200 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Load Custom Bundle (.json)</span>
            </button>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-2.5 pt-1">
            <label className="flex-1 min-w-0 block">
              <span className="block text-xs font-medium text-slate-300 mb-1">
                Load Fall Model Bundle from URL (GitHub raw / Pages / local path)
              </span>
              <input
                type="url"
                value={config.customFallModelUrl ?? ''}
                onChange={(e) => onChange({ customFallModelUrl: e.target.value })}
                placeholder="e.g., https://raw.githubusercontent.com/.../localsight-fall-model.json"
                className="w-full px-3 py-2 text-xs font-mono bg-[#111520] border border-[#232C3D] rounded-md text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500"
              />
            </label>
            <button
              type="button"
              onClick={onLoadFallBundleUrl}
              disabled={!config.customFallModelUrl?.trim()}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md border border-[#2A3446] bg-[#111520] hover:bg-[#1A2131] text-slate-200 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Load from URL</span>
            </button>
          </div>
        </div>
      </div>

      {/* Safe Dry-Run Testing */}
      <div className="bg-[#111520] border border-[#1E2534] rounded-lg p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-100">Test Safety & Comfort Flows</h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Run a safe dry-run to preview how the voice check-in, countdown, alert chime, and
            warm chat work without needing to stage a real fall.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onTestFallCheckIn}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-md border border-amber-500/45 bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ShieldAlert className="w-3.5 h-3.5" />
            <span>Test Fall Check-In</span>
          </button>
          <button
            type="button"
            onClick={onTestStandUpReminder}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-md border border-emerald-500/45 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Footprints className="w-3.5 h-3.5" />
            <span>Test Stand-Up</span>
          </button>
          <button
            type="button"
            onClick={onTestComfortCheckIn}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-md border border-cyan-500/40 bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <HeartHandshake className="w-3.5 h-3.5" />
            <span>Test Comfort Chat</span>
          </button>
        </div>
      </div>
    </section>
  );
};
