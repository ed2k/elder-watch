import React from 'react';
import { ArrowUpRight } from 'lucide-react';

interface VoiceGuideProps {
  onRunCommand: (command: string) => void;
}

const COMMAND_GROUPS = [
  {
    title: 'Safety, Help & Check-Ins',
    commands: [
      { phrase: 'Help me', detail: 'Immediately activates the safety alert and displays caregiver contact info.' },
      { phrase: 'I am okay', detail: 'Cancels an active fall check-in countdown by voice hands-free.' },
      { phrase: 'I feel dizzy', detail: 'Gives calm immediate guidance to sit safely and offers caregiver alert.' },
      { phrase: 'Is the room safe?', detail: 'Checks live camera posture, room brightness, and nearby items.' },
      { phrase: 'Set a medication reminder for 5 minutes', detail: 'Starts a local spoken countdown reminder.' },
    ],
  },
  {
    title: 'Comfortable Chat & Relaxation',
    commands: [
      { phrase: "I'm feeling a bit lonely", detail: 'Starts a warm, empathetic conversation with gentle memory prompts.' },
      { phrase: 'Guide me through calm breathing', detail: 'Begins a 3-cycle spoken slow breathing exercise (4-4-6 cadence).' },
      { phrase: 'Tell me a warm story', detail: 'Reads a short, cozy reflection and invites relaxed conversation.' },
      { phrase: 'Tell me a gentle riddle', detail: 'Starts a friendly, low-pressure riddle exchange.' },
      { phrase: 'What day is today?', detail: 'Speaks the full current day, date, or time clearly.' },
    ],
  },
];

const AUTOMATIC_SENSORS = [
  {
    name: 'Sudden Drop & Posture Watch',
    trigger: 'Tracks downward vertical velocity and horizontal floor posture locally',
    response: 'Opens a calm 30-second "Are you okay?" check-in and captures a local snapshot.',
  },
  {
    name: 'Heavy Thud Impact Sensing',
    trigger: 'Detects low-frequency acoustic impacts through Web Audio FFT',
    response: 'Pairs with posture state to check in immediately if a fall may have occurred.',
  },
  {
    name: 'Hands-Free Voice Safety',
    trigger: 'Continuous browser Speech Recognition listening for "help" or "I am okay"',
    response: 'Escalates or clears alerts without needing to reach the screen.',
  },
  {
    name: 'Quiet-Alone Comfort Check-In',
    trigger: 'Detects extended quiet sitting alone without conversation',
    response: 'Gently checks in to ask how they feel and offer comfortable chat.',
  },
  {
    name: 'Dim Room Fall-Risk Warning',
    trigger: 'Monitors room luminance for sudden darkness',
    response: 'Reminds the elder to turn on a lamp before walking around.',
  },
  {
    name: 'Warm Everyday Presence',
    trigger: 'Recognizes waves, returning to the room, cups/water, books, or pets',
    response: 'Offers gentle greetings, hydration nudges, and friendly comments.',
  },
];

export const VoiceGuide: React.FC<VoiceGuideProps> = ({ onRunCommand }) => {
  return (
    <section className="max-w-5xl mx-auto space-y-10 pb-8">
      <div className="border-b border-[#1E2534] pb-5">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-100">
          Elder Care Voice & Safety Guide
        </h1>
        <p className="mt-1.5 text-sm text-slate-400 max-w-2xl leading-relaxed">
          All fall detection, sound impact sensing, speech recognition, and comfortable
          conversation run 100% locally in this browser tab. Click any phrase below to try it
          immediately on the Monitor screen.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {COMMAND_GROUPS.map((group) => (
          <div
            key={group.title}
            className="bg-[#111520] border border-[#1E2534] rounded-lg p-5 space-y-4"
          >
            <h2 className="text-base font-semibold text-slate-100">{group.title}</h2>
            <div className="divide-y divide-[#1E2534]">
              {group.commands.map((cmd) => (
                <button
                  key={cmd.phrase}
                  type="button"
                  onClick={() => onRunCommand(cmd.phrase)}
                  className="w-full py-3 first:pt-1 last:pb-0 text-left group flex items-start justify-between gap-3 cursor-pointer"
                >
                  <div>
                    <div className="text-sm font-medium text-cyan-300 group-hover:text-cyan-200 transition-colors">
                      &ldquo;{cmd.phrase}&rdquo;
                    </div>
                    <p className="mt-0.5 text-xs text-slate-400 leading-relaxed">{cmd.detail}</p>
                  </div>
                  <ArrowUpRight className="w-4 h-4 text-slate-500 group-hover:text-cyan-300 shrink-0 mt-0.5 transition-colors" />
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>

      <div className="space-y-4">
        <h2 className="text-base font-semibold text-slate-100">
          Automatic On-Device Safety & Comfort Detection
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {AUTOMATIC_SENSORS.map((sensor) => (
            <div
              key={sensor.name}
              className="bg-[#111520] border border-[#1E2534] rounded-lg p-4 space-y-1.5"
            >
              <h3 className="text-sm font-semibold text-slate-100">{sensor.name}</h3>
              <p className="text-xs text-slate-400 leading-relaxed">{sensor.trigger}</p>
              <p className="text-xs text-slate-300 pt-1 leading-relaxed">{sensor.response}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};
