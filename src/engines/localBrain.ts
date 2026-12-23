import type {
  AcousticEvent,
  BrainResponse,
  CaregiverConfig,
  ObserverMode,
  ProactivityLevel,
  SafetyAlertStage,
  VisionSnapshot,
  VisualEvent,
} from '../types/observer';

type ConversationTopic =
  | 'none'
  | 'comfort-checkin'
  | 'lonely'
  | 'day'
  | 'memory'
  | 'riddle'
  | 'breathing-offer'
  | 'wellness';

interface SessionMemory {
  userName: string | null;
  startedAt: number;
  waveCount: number;
  lastReplyAt: number;
  lastProactiveAt: number;
  variantCounter: number;
  topic: ConversationTopic;
  activeRiddleIndex: number;
}

const PROACTIVE_COOLDOWN_MS: Record<ProactivityLevel, number> = {
  low: 28000,
  medium: 14000,
  high: 7000,
};

const WARM_STORIES = [
  'Here is a quiet little thought: in old coastal towns, lighthouse keepers kept a kettle on the stove all evening, not just for themselves, but so anyone walking past in the mist knew a warm light was awake. Sometimes just knowing someone is nearby makes an evening feel lighter. What brings you the most comfort on a quiet evening?',
  'There is an old saying that a garden does not hurry — the roots rest through winter, the leaves stretch in spring, and every season has its own kind of usefulness. Did you ever enjoy gardening, cooking, or spending time outdoors?',
  'Think about the smell of warm bread or fresh tea on a rainy afternoon. Little everyday comforts are often the ones we remember most fondly years later. What is a favorite comforting drink or meal you always enjoy?',
];

const GENTLE_RIDDLES: Array<{ question: string; answer: string }> = [
  {
    question: 'What has hands and a face, yet never holds anything or smiles?',
    answer: 'A clock! Would you like another gentle riddle, or would you prefer to chat?',
  },
  {
    question: 'What gets wetter and wetter the more it dries?',
    answer: 'A towel! That is always a classic one. Want to hear another?',
  },
  {
    question: 'What has keys that open no locks, space without a room, and lets you enter without going inside?',
    answer: 'A piano or keyboard! Do you enjoy listening to piano or favorite old songs?',
  },
];

const COMFORT_CHECKINS = [
  'It has been very peaceful for a little while. How are you feeling right now? I am here if you would like some comfortable chat, a warm story, or a calm breathing break.',
  'Just checking in gently — are you comfortable and doing alright? If you feel like talking about your day or sharing a favorite memory, I would love to listen.',
  'You have been resting quietly. Have you had a sip of water recently? We can also have a relaxed chat whenever you feel like it.',
];

const MEMORY_PROMPTS = [
  'I would love to hear about a favorite place you used to visit — a park, a town, or a cozy kitchen. What did it look like?',
  'Music stays with us for a lifetime. Is there a song or singer from years ago that always lifts your mood?',
  'What is a simple small thing from your week that made you smile, even just a little?',
];

function pickVariant<T>(items: T[], seed: number): T {
  return items[Math.abs(seed) % items.length];
}

function formatDuration(totalSec: number): string {
  const s = Math.max(0, Math.round(totalSec));
  if (s < 60) return `${s} second${s === 1 ? '' : 's'}`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  if (rem === 0) return `${m} minute${m === 1 ? '' : 's'}`;
  return `${m} minute${m === 1 ? '' : 's'} and ${rem} second${rem === 1 ? '' : 's'}`;
}

function formatList(items: string[]): string {
  if (items.length === 0) return '';
  if (items.length === 1) return items[0];
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(', ')}, and ${items[items.length - 1]}`;
}

function articleFor(word: string): string {
  return /^[aeiou]/i.test(word) ? `an ${word}` : `a ${word}`;
}

function parseTimerRequest(text: string): { seconds: number; label: string } | null {
  const lower = text.toLowerCase();
  if (!/\b(timer|countdown|remind|reminder|medicine|medication|tea)\b/.test(lower)) return null;

  let total = 0;
  const hourMatch = lower.match(/(\d+)\s*(?:h|hr|hrs|hour|hours)\b/);
  const minMatch = lower.match(/(\d+)\s*(?:m|min|mins|minute|minutes)\b/);
  const secMatch = lower.match(/(\d+)\s*(?:s|sec|secs|second|seconds)\b/);

  if (hourMatch) total += parseInt(hourMatch[1], 10) * 3600;
  if (minMatch) total += parseInt(minMatch[1], 10) * 60;
  if (secMatch) total += parseInt(secMatch[1], 10);

  if (total <= 0) return null;
  total = Math.min(total, 4 * 3600);
  const label = /\b(medicine|medication|pill)\b/.test(lower)
    ? 'Medication reminder'
    : /\btea\b/.test(lower)
      ? 'Tea timer'
      : 'Reminder';
  return { seconds: total, label };
}

export class LocalObserverBrain {
  private memory: SessionMemory = {
    userName: null,
    startedAt: Date.now(),
    waveCount: 0,
    lastReplyAt: 0,
    lastProactiveAt: 0,
    variantCounter: 0,
    topic: 'none',
    activeRiddleIndex: 0,
  };

  public setElderName(name: string): void {
    const trimmed = name.trim();
    this.memory.userName = trimmed || null;
  }

  public describeScene(vision: VisionSnapshot | null, cameraActive: boolean): string {
    if (!cameraActive || !vision) {
      return 'The camera is off right now. Turn on the camera so I can watch over the room and check safety.';
    }
    if (vision.lensCovered) {
      return 'The camera view is completely dark or covered right now.';
    }

    const parts: string[] = [];
    const nonPerson = Array.from(
      new Set(vision.objects.filter((o) => o.label !== 'person').map((o) => o.label))
    );

    if (vision.presence === 'away') {
      parts.push('I do not see anyone in the room right now');
    } else {
      parts.push(`I can see you clearly — posture looks ${vision.postureLabel.toLowerCase()}`);
    }

    if (nonPerson.length > 0) {
      parts.push(`with ${formatList(nonPerson.slice(0, 3).map((x) => articleFor(x)))} nearby`);
    }

    const lightSafety =
      vision.lighting === 'Dark' || vision.lighting === 'Dim'
        ? `The room is ${vision.lighting.toLowerCase()} (${vision.brightness}%), so turning on a lamp is safer before walking.`
        : `Room lighting is ${vision.lighting.toLowerCase()} (${vision.brightness}%) and clear for safe movement.`;

    return `${parts.join(', ')}. ${lightSafety}`;
  }

  public createComfortCheckIn(elderName?: string): string {
    this.memory.variantCounter++;
    this.memory.topic = 'comfort-checkin';
    const name = elderName?.trim() || this.memory.userName;
    const prefix = name ? `${name}, ` : '';
    const line = pickVariant(COMFORT_CHECKINS, this.memory.variantCounter);
    return `${prefix}${line[0].toLowerCase()}${line.slice(1)}`;
  }

  public handleUserMessage(
    rawText: string,
    ctx: {
      vision: VisionSnapshot | null;
      cameraActive: boolean;
      mode: ObserverMode;
      voiceEnabled: boolean;
      alertStage: SafetyAlertStage;
      caregiver: CaregiverConfig;
      timerActive: boolean;
      timerRemaining: number;
    }
  ): BrainResponse {
    const text = rawText.trim();
    const lower = text.toLowerCase();
    this.memory.lastReplyAt = Date.now();
    this.memory.variantCounter++;

    const elderName = ctx.caregiver.elderName.trim() || this.memory.userName;
    const dearName = elderName ? `, ${elderName}` : '';
    const cgName = ctx.caregiver.caregiverName.trim() || 'your caregiver';

    // ------------------------------------------------------------------------
    // 1. PRIORITY: ACTIVE SAFETY CHECK-IN / EMERGENCY DISTRESS HANDLING
    // ------------------------------------------------------------------------
    const isDistressCall =
      /\b(help me|need help|i fell|i've fallen|i slipped|can't get up|cannot get up|hurt myself|i am hurt|i'm hurt|emergency|call 911|call ambulance|call doctor|call my|chest pain|can't breathe)\b/.test(
        lower
      ) || /^help!?$/.test(lower);

    if (isDistressCall) {
      this.memory.topic = 'none';
      return {
        reply: `I hear you${dearName}. Stay still and take slow breaths — I am activating the safety alert right now so ${cgName} can be reached.`,
        speak: true,
        action: {
          type: 'escalate-help',
          reason: `Spoken request for help: "${text}"`,
        },
      };
    }

    if (ctx.alertStage === 'checking' || ctx.alertStage === 'alert') {
      const isOkayReply =
        /\b(i'm okay|i am okay|i'm ok|i am ok|i'm fine|i am fine|alright|all right|false alarm|don't worry|cancel|no need|just dropped|i'm safe|safe)\b/.test(
          lower
        );
      if (isOkayReply) {
        this.memory.topic = 'wellness';
        return {
          reply: `I am so glad you are okay${dearName}. I have canceled the alert. Take your time — would you like to rest or chat for a moment?`,
          speak: true,
          action: { type: 'confirm-safe' },
        };
      }
    }

    // ------------------------------------------------------------------------
    // 2. GUIDED BREATHING / ANXIETY / RELAXATION
    // ------------------------------------------------------------------------
    if (/\b(stop breathing|end breathing|enough breathing)\b/.test(lower)) {
      return {
        reply: `Of course${dearName}. Whenever you want to pause and breathe again, just ask.`,
        speak: ctx.voiceEnabled,
        action: { type: 'stop-breathing' },
      };
    }

    if (
      /\b(breathing|breathe with me|calm me down|help me relax|anxious|anxiety|worried|nervous|scared|stressed|panic|can't sleep|cannot sleep|restless)\b/.test(
        lower
      )
    ) {
      if (/\b(breathing|breathe|relax|calm)\b/.test(lower)) {
        this.memory.topic = 'none';
        return {
          reply: `Let us take three slow, gentle breaths together${dearName}. Sit comfortably and follow along with me.`,
          speak: ctx.voiceEnabled,
          action: { type: 'start-breathing' },
        };
      }
      this.memory.topic = 'breathing-offer';
      return {
        reply: `It is completely okay to feel that way${dearName}. You are safe right here, and I am right beside you. Would you like me to guide you through a slow, calming breathing exercise, or would you rather talk about what is on your mind?`,
        speak: ctx.voiceEnabled,
      };
    }

    // ------------------------------------------------------------------------
    // 3. LONELINESS, SADNESS & COMFORTABLE CHAT
    // ------------------------------------------------------------------------
    if (
      /\b(lonely|alone|miss my|missing|bored|nobody|no one|sad|down today|quiet today|keep me company|comfortable chat|talk to me|chat with me)\b/.test(
        lower
      )
    ) {
      this.memory.topic = 'lonely';
      const prompt = pickVariant(MEMORY_PROMPTS, this.memory.variantCounter);
      return {
        reply: `I am right here with you${dearName}, and I am always glad to keep you company. ${prompt}`,
        speak: ctx.voiceEnabled,
      };
    }

    // ------------------------------------------------------------------------
    // 4. PHYSICAL DISCOMFORT / DIZZINESS / FATIGUE (GENTLE CARE CHECK)
    // ------------------------------------------------------------------------
    if (/\b(dizzy|lightheaded|faint|weak|spinning)\b/.test(lower)) {
      this.memory.topic = 'wellness';
      return {
        reply: `Please sit down slowly and stay steady${dearName}, do not stand up quickly while feeling dizzy. Take a slow breath and sip some water if it is within reach. Should I alert ${cgName} for you, or keep watching quietly while you rest?`,
        speak: true,
      };
    }

    if (/\b(tired|sleepy|exhausted|headache|ache|sore|cold|chilly|thirsty)\b/.test(lower)) {
      this.memory.topic = 'wellness';
      return {
        reply: `Take it gentle on yourself${dearName}. A warm drink, a cozy blanket, or resting your eyes for a few minutes can really help. I will stay right here watching out for your safety while you rest.`,
        speak: ctx.voiceEnabled,
      };
    }

    // ------------------------------------------------------------------------
    // 5. STORIES, RIDDLES & CONVERSATIONAL CONTINUATION
    // ------------------------------------------------------------------------
    if (/\b(story|something warm|something nice|cheer me up|comforting thought)\b/.test(lower)) {
      this.memory.topic = 'memory';
      return {
        reply: pickVariant(WARM_STORIES, this.memory.variantCounter),
        speak: ctx.voiceEnabled,
      };
    }

    if (/\b(riddle|brain teaser|quiz|play a game|puzzle)\b/.test(lower)) {
      const idx = this.memory.variantCounter % GENTLE_RIDDLES.length;
      this.memory.activeRiddleIndex = idx;
      this.memory.topic = 'riddle';
      return {
        reply: `Here is a gentle riddle: ${GENTLE_RIDDLES[idx].question} Take a guess, or say "answer" whenever you are ready.`,
        speak: ctx.voiceEnabled,
      };
    }

    if (
      this.memory.topic === 'riddle' &&
      /\b(answer|tell me|give up|don't know|clock|towel|piano|keyboard)\b/.test(lower)
    ) {
      const riddle = GENTLE_RIDDLES[this.memory.activeRiddleIndex];
      this.memory.topic = 'none';
      const guessedRight =
        (this.memory.activeRiddleIndex === 0 && lower.includes('clock')) ||
        (this.memory.activeRiddleIndex === 1 && lower.includes('towel')) ||
        (this.memory.activeRiddleIndex === 2 &&
          (lower.includes('piano') || lower.includes('keyboard')));
      return {
        reply: guessedRight
          ? `You got it right! ${riddle.answer}`
          : `The answer is: ${riddle.answer}`,
        speak: ctx.voiceEnabled,
      };
    }

    if (this.memory.topic === 'breathing-offer' && /\b(yes|sure|please|okay|ok|breathe)\b/.test(lower)) {
      this.memory.topic = 'none';
      return {
        reply: `Wonderful. Let us take three slow, comforting breaths together${dearName}.`,
        speak: ctx.voiceEnabled,
        action: { type: 'start-breathing' },
      };
    }

    if (/\b(about my day|my day|good day|had a good|had a nice)\b/.test(lower)) {
      this.memory.topic = 'day';
      return {
        reply: `I would love to hear about your day${dearName}. What was the nicest moment, or what have you been enjoying today?`,
        speak: ctx.voiceEnabled,
      };
    }

    // ------------------------------------------------------------------------
    // 6. NAME INTRODUCTION
    // ------------------------------------------------------------------------
    const nameMatch = text.match(/(?:my name is|call me)\s+([A-Za-z]{2,18})\b/i);
    if (nameMatch) {
      const captured = nameMatch[1][0].toUpperCase() + nameMatch[1].slice(1).toLowerCase();
      this.memory.userName = captured;
      return {
        reply: `It is lovely to know your name, ${captured}. I will look out for your safety and keep you company right here locally.`,
        speak: ctx.voiceEnabled,
      };
    }

    // ------------------------------------------------------------------------
    // 7. ROOM SAFETY, VISION & REMINDERS
    // ------------------------------------------------------------------------
    if (
      /\b(room safe|is it safe|check the room|check safety|what do you see|can you see me|how is the light|lighting)\b/.test(
        lower
      )
    ) {
      return {
        reply: this.describeScene(ctx.vision, ctx.cameraActive),
        speak: ctx.voiceEnabled,
      };
    }

    if (/\b(take a photo|take a picture|snap a photo|capture)\b/.test(lower)) {
      if (!ctx.cameraActive) {
        return {
          reply: 'Turn on the camera first so I can save a local snapshot.',
          speak: ctx.voiceEnabled,
        };
      }
      return {
        reply: 'Saved a snapshot to your local Captures tab.',
        speak: ctx.voiceEnabled,
        action: { type: 'capture-snapshot' },
      };
    }

    if (/\b(stop timer|cancel timer|cancel reminder)\b/.test(lower)) {
      return {
        reply: ctx.timerActive ? 'I have stopped the reminder timer.' : 'There is no reminder running right now.',
        speak: ctx.voiceEnabled,
        action: { type: 'stop-timer' },
      };
    }

    const timerReq = parseTimerRequest(text);
    if (timerReq) {
      return {
        reply: `I set your ${timerReq.label.toLowerCase()} for ${formatDuration(timerReq.seconds)}. I will gently remind you when it is time.`,
        speak: ctx.voiceEnabled,
        action: {
          type: 'start-timer',
          seconds: timerReq.seconds,
          timerLabel: timerReq.label,
        },
      };
    }

    // Time & Date (very helpful for seniors!)
    if (/\b(what time|current time|tell me the time)\b/.test(lower)) {
      const nowStr = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      return {
        reply: `It is ${nowStr} right now${dearName}.`,
        speak: ctx.voiceEnabled,
      };
    }

    if (/\b(what day|what date|today's date|what is today)\b/.test(lower)) {
      const dateStr = new Date().toLocaleDateString([], {
        weekday: 'long',
        month: 'long',
        day: 'numeric',
        year: 'numeric',
      });
      return {
        reply: `Today is ${dateStr}.`,
        speak: ctx.voiceEnabled,
      };
    }

    // Mode switching
    if (/\b(safety mode|safety watch|quiet watch)\b/.test(lower)) {
      return {
        reply: 'Switched to Safety Watch mode. I will stay quiet and keep watching carefully for falls or calls for help.',
        speak: ctx.voiceEnabled,
        action: { type: 'set-mode', mode: 'safety' },
      };
    }
    if (/\b(comfort mode|comfort chat|companion mode|care mode)\b/.test(lower)) {
      return {
        reply: 'I am in Care and Chat mode — watching out for safety and always ready for a comfortable conversation.',
        speak: ctx.voiceEnabled,
        action: { type: 'set-mode', mode: 'care' },
      };
    }

    // Greetings & polite warmth
    if (/^(hi|hello|hey|good morning|good afternoon|good evening)\b/.test(lower)) {
      const hour = new Date().getHours();
      const partOfDay = hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening';
      this.memory.topic = 'day';
      return {
        reply: `Good ${partOfDay}${dearName}! It is so nice to hear your voice. How are you feeling today?`,
        speak: ctx.voiceEnabled,
      };
    }

    if (/\b(thank you|thanks|appreciate|kind of you)\b/.test(lower)) {
      return {
        reply: `You are most welcome${dearName}. I am always right here whenever you want company or a quiet hand watching over the room.`,
        speak: ctx.voiceEnabled,
      };
    }

    if (/\b(who are you|how do you work|privacy|local)\b/.test(lower)) {
      return {
        reply:
          'I am your local care companion running completely inside this browser tab. Your camera and voice never leave this device — I watch for falls and low lighting, and stay ready for a comfortable chat anytime.',
        speak: ctx.voiceEnabled,
      };
    }

    // Warm empathetic continuation for natural everyday chatting
    if (
      this.memory.topic === 'lonely' ||
      this.memory.topic === 'day' ||
      this.memory.topic === 'memory' ||
      this.memory.topic === 'comfort-checkin'
    ) {
      const warmFollowUps = [
        `That sounds really meaningful${dearName}. Tell me a little more — what part of it do you remember most?`,
        `Thank you for sharing that with me${dearName}. It is nice to take a calm moment and talk things through. Would you like to keep chatting, or hear a cozy short story?`,
        `I am glad you told me that${dearName}. How did that make you feel? I am right here listening.`,
      ];
      return {
        reply: pickVariant(warmFollowUps, this.memory.variantCounter),
        speak: ctx.voiceEnabled,
      };
    }

    // Default warm companion reply
    return {
      reply: `I hear you${dearName}. I am right here keeping watch locally — tell me more about your day, ask for a warm story or calm breathing exercise, or ask me to check the room anytime.`,
      speak: ctx.voiceEnabled,
    };
  }

  public handleVisualEvent(
    event: VisualEvent,
    ctx: {
      mode: ObserverMode;
      proactivity: ProactivityLevel;
      voiceEnabled: boolean;
      caregiver: CaregiverConfig;
      alertActive: boolean;
    }
  ): { observationText: string; response?: BrainResponse } {
    const now = Date.now();
    const cooldown = PROACTIVE_COOLDOWN_MS[ctx.proactivity];
    const elderName = ctx.caregiver.elderName.trim() || this.memory.userName;
    const dearName = elderName ? `, ${elderName}` : '';

    this.memory.variantCounter++;

    // 1. FALL DETECTION — ALWAYS HIGHEST PRIORITY REGARDLESS OF MODE OR COOLDOWN
    if (event.type === 'fall-detected') {
      const reason = event.fallReason ?? 'Possible fall detected on camera';
      return {
        observationText: `Safety alert trigger: ${reason}.`,
        response: {
          reply: `Are you okay${dearName}? I noticed a sudden drop. Say "I am okay" or press the green button if you are alright. If you need help, say "help" now.`,
          speak: true,
          action: {
            type: 'trigger-fall-check',
            reason,
          },
        },
      };
    }

    // Do not interrupt an active fall check-in with casual chatter
    if (ctx.alertActive) {
      return { observationText: 'Monitoring room during active safety check-in.' };
    }

    // 2. COMFORT CHECK-IN AFTER QUIET ALONE TIME
    if (event.type === 'comfort-checkin-due') {
      const mins = event.quietMinutes ?? 2;
      const obs = `Quiet period reached (${mins} min without conversation).`;
      if (ctx.mode === 'safety') {
        return { observationText: `${obs} (Silent in Safety Watch mode)` };
      }
      this.memory.lastProactiveAt = now;
      return {
        observationText: `${obs} Offering comfortable check-in.`,
        response: {
          reply: this.createComfortCheckIn(elderName ?? undefined),
          speak: ctx.voiceEnabled,
        },
      };
    }

    const canSpeakCasually =
      ctx.mode !== 'safety' && now - this.memory.lastProactiveAt >= cooldown;

    // 3. LOW LIGHTING SAFETY WARNING (even in Safety Watch mode!)
    if (event.type === 'lighting-shift' && event.lighting === 'Dark') {
      const obs = 'Room lighting dropped to dark level — higher trip/fall risk.';
      if (now - this.memory.lastProactiveAt < 15000) return { observationText: obs };
      this.memory.lastProactiveAt = now;
      return {
        observationText: obs,
        response: {
          reply: `It has gotten quite dark in the room${dearName}. Please turn on a lamp before walking around so you can see clearly.`,
          speak: ctx.voiceEnabled,
        },
      };
    }

    // 4. WAVE GESTURE — FRIENDLY GREETING
    if (event.type === 'gesture' && event.gesture === 'wave') {
      this.memory.waveCount++;
      const obs = 'Waving gesture detected on camera.';
      if (!canSpeakCasually) return { observationText: obs };
      this.memory.lastProactiveAt = now;
      this.memory.topic = 'day';
      return {
        observationText: obs,
        response: {
          reply: `Hello${dearName}! I saw you wave. How are you feeling right now? We can have a nice chat whenever you like.`,
          speak: ctx.voiceEnabled,
        },
      };
    }

    if (event.type === 'gesture' && event.gesture === 'lens-covered') {
      return { observationText: 'Camera view became dark or covered.' };
    }

    if (event.type === 'gesture' && event.gesture === 'lens-uncovered') {
      return { observationText: 'Camera view restored.' };
    }

    // 5. PRESENCE TRANSITIONS
    if (event.type === 'presence-shift') {
      if (event.gesture === 'left-frame') {
        return { observationText: 'Person stepped out of camera view.' };
      }
      if (event.gesture === 'returned') {
        const dur = event.awayDurationSec ?? 0;
        const obs = `Returned to camera view after ${formatDuration(dur)}.`;
        if (!canSpeakCasually) return { observationText: obs };
        this.memory.lastProactiveAt = now;
        this.memory.topic = 'comfort-checkin';
        return {
          observationText: obs,
          response: {
            reply: `Welcome back${dearName}! Good to see you safely in the room again. How are you feeling?`,
            speak: ctx.voiceEnabled,
          },
        };
      }
    }

    // 6. HELPFUL EVERYDAY OBJECT OBSERVATIONS (Hydration / Reading / Companion Pets)
    if (event.type === 'object-entered' && event.objectLabel) {
      const label = event.objectLabel;
      const obs = `Detected ${articleFor(label)} in view (${Math.round((event.objectScore ?? 0.6) * 100)}%).`;
      if (!canSpeakCasually) return { observationText: obs };

      if (label === 'cup' || label === 'bottle') {
        this.memory.lastProactiveAt = now;
        return {
          observationText: obs,
          response: {
            reply: `Nice to see a ${label} nearby${dearName} — staying hydrated with tea or water is wonderful.`,
            speak: ctx.voiceEnabled,
          },
        };
      }
      if (label === 'book') {
        this.memory.lastProactiveAt = now;
        this.memory.topic = 'memory';
        return {
          observationText: obs,
          response: {
            reply: `It looks like you have a book with you${dearName}. Are you reading something enjoyable today?`,
            speak: ctx.voiceEnabled,
          },
        };
      }
      if (label === 'cat' || label === 'dog') {
        this.memory.lastProactiveAt = now;
        return {
          observationText: obs,
          response: {
            reply: `I spotted a ${label} keeping you company! Pets bring such warmth to a room.`,
            speak: ctx.voiceEnabled,
          },
        };
      }
      return { observationText: obs };
    }

    return { observationText: 'Room status updated.' };
  }

  public handleAcousticEvent(
    event: AcousticEvent,
    ctx: {
      mode: ObserverMode;
      proactivity: ProactivityLevel;
      voiceEnabled: boolean;
      caregiver: CaregiverConfig;
      vision: VisionSnapshot | null;
      alertActive: boolean;
    }
  ): { observationText: string; response?: BrainResponse } {
    const elderName = ctx.caregiver.elderName.trim() || this.memory.userName;
    const dearName = elderName ? `, ${elderName}` : '';

    if (ctx.alertActive) {
      return { observationText: `Sound event during active alert (${event.type}).` };
    }

    // Heavy low-frequency impact/thud — always check in gently!
    if (event.type === 'thud') {
      const isLowOrAway =
        !ctx.vision ||
        ctx.vision.posture === 'low' ||
        ctx.vision.posture === 'horizontal' ||
        ctx.vision.presence === 'away';

      if (isLowOrAway) {
        return {
          observationText: `Heavy impact thud detected (${event.intensity}%) with low/absent posture.`,
          response: {
            reply: `I heard a heavy thud${dearName} — are you okay? Please say "I am okay" or press the green button so I know you are safe.`,
            speak: true,
            action: {
              type: 'trigger-fall-check',
              reason: 'Heavy low-frequency impact sound detected',
            },
          },
        };
      }

      return {
        observationText: `Heavy thud heard (${event.intensity}%), subject appears upright.`,
        response: {
          reply: `I heard a loud thump just now${dearName}. Did something drop, or are you alright?`,
          speak: ctx.voiceEnabled,
        },
      };
    }

    if (event.type === 'clap') {
      const obs = `Clap detected (${event.intensity}%).`;
      if (ctx.mode === 'safety') return { observationText: obs };
      return {
        observationText: obs,
        response: {
          reply: `I heard your clap${dearName}! I am right here — what can I do for you?`,
          speak: ctx.voiceEnabled,
        },
      };
    }

    return {
      observationText: `Sudden loud ambient sound detected (${event.intensity}%).`,
    };
  }
}
