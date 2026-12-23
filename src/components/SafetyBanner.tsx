import React from 'react';
import {
  CheckCircle2,
  Clock,
  Footprints,
  PhoneCall,
  ShieldAlert,
  ShieldCheck,
  Volume2,
  VolumeX,
  Wind,
} from 'lucide-react';
import type {
  BreathingState,
  CaregiverConfig,
  SafetyAlertState,
  StandUpReminderState,
} from '../types/observer';

interface SafetyBannerProps {
  alert: SafetyAlertState;
  caregiver: CaregiverConfig;
  breathing: BreathingState;
  standUpReminder: StandUpReminderState;
  onConfirmSafe: () => void;
  onMarkFalsePositive: () => void;
  onEscalateNow: () => void;
  onToggleAlarmMute: () => void;
  onStopBreathing: () => void;
  onDismissStandUp: () => void;
  onSnoozeStandUp: () => void;
}

export const SafetyBanner: React.FC<SafetyBannerProps> = ({
  alert,
  caregiver,
  breathing,
  standUpReminder,
  onConfirmSafe,
  onMarkFalsePositive,
  onEscalateNow,
  onToggleAlarmMute,
  onStopBreathing,
  onDismissStandUp,
  onSnoozeStandUp,
}) => {
  const showAlert = alert.stage !== 'none';

  if (!showAlert && !breathing.active && !standUpReminder.active) return null;

  const phaseText =
    breathing.phase === 'inhale'
      ? 'Breathe in slowly through your nose'
      : breathing.phase === 'hold'
        ? 'Hold gently and relax your shoulders'
        : 'Breathe out slowly and softly';

  const cleanPhone = caregiver.caregiverPhone.replace(/[^+\d]/g, '');
  const hasCapturedEvent = Boolean(alert.eventId);

  return (
    <div className="space-y-3 mb-4">
      {alert.stage === 'checking' && (
        <div
          role="alert"
          aria-live="assertive"
          className="bg-[#1B160D] border border-amber-500/60 rounded-lg p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
        >
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="w-10 h-10 rounded-md bg-amber-500/15 border border-amber-500/40 flex items-center justify-center text-amber-300 shrink-0 mt-0.5">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-amber-200">
                <span>Safety Check-In: Are you okay?</span>
                <span aria-hidden="true" className="text-amber-500/60">
                  ·
                </span>
                <span className="font-mono tabular-nums text-amber-300">
                  Alert in {alert.countdownSeconds}s
                </span>
              </div>
              <p className="mt-1 text-sm text-slate-200 leading-snug">{alert.reason}</p>
              <p className="mt-1 text-xs text-slate-400">
                Captured automatically for review. Say &ldquo;I am okay&rdquo; to cancel, or mark
                as False Positive to fine-tune the detector.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {hasCapturedEvent && (
              <button
                type="button"
                onClick={onMarkFalsePositive}
                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 py-2.5 text-sm font-semibold rounded-md bg-emerald-500 hover:bg-emerald-400 text-slate-950 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>I&apos;m Okay · False Positive</span>
              </button>
            )}
            {!hasCapturedEvent && (
              <button
                type="button"
                onClick={onConfirmSafe}
                className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 text-sm font-semibold rounded-md bg-emerald-500 hover:bg-emerald-400 text-slate-950 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>I&apos;m Okay</span>
              </button>
            )}
            <button
              type="button"
              onClick={onEscalateNow}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2.5 text-sm font-semibold rounded-md bg-rose-600 hover:bg-rose-500 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Need Help Now</span>
            </button>
          </div>
        </div>
      )}

      {alert.stage === 'alert' && (
        <div
          role="alert"
          aria-live="assertive"
          className="bg-[#211015] border border-rose-500/75 rounded-lg p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
        >
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="w-10 h-10 rounded-md bg-rose-500/20 border border-rose-500/50 flex items-center justify-center text-rose-300 shrink-0 mt-0.5">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-rose-200">
                <span>Active Fall & Safety Alert</span>
                <span aria-hidden="true" className="text-rose-500/60">
                  ·
                </span>
                <span className="font-mono tabular-nums text-xs text-rose-300">
                  {new Date(alert.triggeredAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                  })}
                </span>
              </div>
              <p className="mt-1 text-sm text-slate-100 leading-snug">{alert.reason}</p>
              <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-300">
                <span>
                  Caregiver:{' '}
                  <strong className="font-medium text-white">
                    {caregiver.caregiverName || 'Not set'}
                  </strong>
                  {caregiver.caregiverRelation ? ` (${caregiver.caregiverRelation})` : ''}
                </span>
                {caregiver.caregiverPhone && (
                  <>
                    <span aria-hidden="true" className="text-slate-500">
                      ·
                    </span>
                    <span className="font-mono tabular-nums">{caregiver.caregiverPhone}</span>
                  </>
                )}
                {caregiver.careNotes && (
                  <>
                    <span aria-hidden="true" className="text-slate-500">
                      ·
                    </span>
                    <span className="text-slate-300">{caregiver.careNotes}</span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {cleanPhone && (
              <a
                href={`tel:${cleanPhone}`}
                className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2.5 text-sm font-semibold rounded-md bg-rose-600 hover:bg-rose-500 text-white transition-colors whitespace-nowrap shrink-0"
              >
                <PhoneCall className="w-4 h-4" />
                <span>Call {caregiver.caregiverName || 'Caregiver'}</span>
              </a>
            )}
            <button
              type="button"
              onClick={onToggleAlarmMute}
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3.5 py-2.5 text-xs font-medium rounded-md border border-rose-400/40 bg-[#170C10] hover:bg-[#2A131A] text-rose-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {alert.alarmMuted ? (
                <>
                  <Volume2 className="w-4 h-4" />
                  <span>Unmute Chime</span>
                </>
              ) : (
                <>
                  <VolumeX className="w-4 h-4" />
                  <span>Mute Chime</span>
                </>
              )}
            </button>
            {hasCapturedEvent && (
              <button
                type="button"
                onClick={onMarkFalsePositive}
                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3.5 py-2.5 text-xs font-medium rounded-md border border-cyan-500/45 bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>Mark False Positive</span>
              </button>
            )}
            <button
              type="button"
              onClick={onConfirmSafe}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2.5 text-sm font-semibold rounded-md bg-emerald-500 hover:bg-emerald-400 text-slate-950 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>Mark Safe</span>
            </button>
          </div>
        </div>
      )}

      {breathing.active && alert.stage === 'none' && (
        <div
          aria-live="polite"
          className="bg-[#0F1924] border border-cyan-500/45 rounded-lg px-4 py-3.5 flex flex-wrap items-center justify-between gap-4"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-md bg-cyan-500/15 border border-cyan-500/35 flex items-center justify-center text-cyan-300 shrink-0">
              <Wind className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-sm font-medium text-cyan-100">
                <span>{phaseText}</span>
                <span aria-hidden="true" className="text-cyan-500/50">
                  ·
                </span>
                <span className="font-mono tabular-nums text-cyan-300">
                  {breathing.phaseSecondsLeft}s
                </span>
              </div>
              <div className="mt-0.5 text-xs text-slate-400 font-mono tabular-nums">
                Calm breathing guide · Cycle {breathing.cycle} of {breathing.totalCycles}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onStopBreathing}
            className="px-3.5 py-2 text-xs font-medium rounded-md border border-[#2A3B52] text-slate-200 hover:text-white hover:bg-[#172536] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            End Exercise
          </button>
        </div>
      )}

      {standUpReminder.active && alert.stage === 'none' && (
        <div
          role="status"
          aria-live="polite"
          className="bg-[#0D1A18] border border-emerald-500/45 rounded-lg px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-9 h-9 rounded-md bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center text-emerald-300 shrink-0 mt-0.5">
              <Footprints className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-emerald-200">
                <span>Gentle Stand-Up Reminder</span>
                <span aria-hidden="true" className="text-emerald-500/50">
                  ·
                </span>
                <span className="font-mono tabular-nums text-emerald-300">
                  Seated {standUpReminder.stillMinutes} min
                </span>
              </div>
              <p className="mt-0.5 text-xs text-slate-300 leading-relaxed">
                Whenever you feel steady, take a slow moment to stand up, stretch your legs, or sip
                some water. Timer resets automatically once you move around.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onSnoozeStandUp}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-[#253B36] bg-[#0B0E14] hover:bg-[#142622] text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Clock className="w-3.5 h-3.5" />
              <span>Remind in 5 min</span>
            </button>
            <button
              type="button"
              onClick={onDismissStandUp}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md bg-emerald-500 hover:bg-emerald-400 text-slate-950 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>I Stood Up · Reset</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
