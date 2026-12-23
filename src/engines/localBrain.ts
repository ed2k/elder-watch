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
import {
  findBestMatchingSentence,
  searchDictionaryOnline,
  searchWeatherOnline,
  searchWikipediaOnline,
} from './webSearchEngine';

type ConversationTopic =
  | 'none'
  | 'comfort-checkin'
  | 'lonely'
  | 'day'
  | 'memory'
  | 'riddle'
  | 'wellness'
  | 'web-topic';

type AssistantOffer = 'none' | 'breathing' | 'story' | 'riddle' | 'more-info' | 'caregiver-alert';

interface ChatTurn {
  role: 'user' | 'assistant';
  text: string;
  timestamp: number;
}

interface SessionMemory {
  userName: string | null;
  startedAt: number;
  lastReplyAt: number;
  variantCounter: number;
  topic: ConversationTopic;
  offer: AssistantOffer;
  activeRiddleIndex: number;
  history: ChatTurn[];
  activeSubject: string | null;
  activeParagraphs: string[];
  nextParagraphIndex: number;
  activeSourceUrl?: string;
  activeSourceName?: string;
  activeCity: string | null;
  userNotes: string[];
}

export interface MessageContext {
  vision: VisionSnapshot | null;
  cameraActive: boolean;
  mode: ObserverMode;
  voiceEnabled: boolean;
  webSearchEnabled: boolean;
  alertStage: SafetyAlertStage;
  caregiver: CaregiverConfig;
  timerActive: boolean;
  timerRemaining: number;
}

const WARM_STORIES = [
  'In old coastal towns, lighthouse keepers kept a kettle on the stove all evening so anyone walking past in the mist knew a warm light was awake. What brings you the most comfort on a quiet evening?',
  'A garden never hurries — the roots rest through winter, the leaves stretch in spring, and every season has its own quiet purpose. Did you ever enjoy gardening or spending time outdoors?',
  'The smell of warm bread or fresh tea on a rainy afternoon is one of those small comforts we remember for decades. What is a favorite comforting drink or meal you enjoy?',
];

const GENTLE_RIDDLES: Array<{ question: string; answer: string }> = [
  {
    question: 'What has hands and a face, yet never holds anything or smiles?',
    answer: 'A clock! Want another riddle?',
  },
  {
    question: 'What gets wetter and wetter the more it dries?',
    answer: 'A towel! Want another riddle?',
  },
  {
    question: 'What has keys that open no locks, and space without a room?',
    answer: 'A piano or keyboard! Want another riddle?',
  },
];

const COMFORT_CHECKINS = [
  'How are you feeling right now? I am here if you would like to chat or look something up.',
  'Checking in gently — are you comfortable and doing alright?',
  'Have you had a sip of water recently? Let me know if you want to talk or ask a question.',
];

const MEMORY_PROMPTS = [
  'What is a favorite place you used to love visiting?',
  'Is there a song or singer from years ago that always lifts your mood?',
  'What is one small thing from this week that made you smile?',
];

const STANDUP_REMINDERS = [
  'Whenever you feel steady, taking a gentle moment to stand up, stretch your legs, or take a few slow steps is great for circulation.',
  'If you feel steady, this is a good time to slowly stand up, stretch your shoulders, and take a sip of water.',
  'When you are ready, use your armrests to stand up slowly and stretch for a moment.',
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

function summarizeParagraph(text: string, maxChars = 320): string {
  const sentences = text
    .replace(/\s+/g, ' ')
    .trim()
    .split(/(?<=[.!?])\s+/)
    .filter((s) => s.length > 8);
  let out = '';
  for (const s of sentences.slice(0, 2)) {
    if (out && out.length + s.length + 1 > maxChars) break;
    out = out ? `${out} ${s}` : s;
  }
  return out || text.slice(0, maxChars);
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

function tryLocalMathOrConversion(text: string): string | null {
  const lower = text.toLowerCase().trim();

  // Temperature conversion
  const fToC = lower.match(/(-?\d+(?:\.\d+)?)\s*(?:degrees?\s*)?(?:f|fahrenheit)\b.*?\b(?:c|celsius)\b/);
  if (fToC) {
    const f = parseFloat(fToC[1]);
    const c = ((f - 32) * 5) / 9;
    return `${f}°F is about ${c.toFixed(1)}°C.`;
  }
  const cToF = lower.match(/(-?\d+(?:\.\d+)?)\s*(?:degrees?\s*)?(?:c|celsius)\b.*?\b(?:f|fahrenheit)\b/);
  if (cToF) {
    const c = parseFloat(cToF[1]);
    const f = (c * 9) / 5 + 32;
    return `${c}°C is about ${f.toFixed(1)}°F.`;
  }

  // Simple two-number arithmetic ("what is 18 times 4", "125 + 48")
  const mathMatch = lower.match(
    /(?:what(?:'s| is)\s+)?(-?\d+(?:\.\d+)?)\s*(plus|\+|minus|-|times|multiplied by|x|\*|divided by|over|\/)\s*(-?\d+(?:\.\d+)?)\b/
  );
  if (mathMatch) {
    const a = parseFloat(mathMatch[1]);
    const op = mathMatch[2];
    const b = parseFloat(mathMatch[3]);
    let res: number | null = null;
    if (op === '+' || op === 'plus') res = a + b;
    else if (op === '-' || op === 'minus') res = a - b;
    else if (op === '*' || op === 'x' || op === 'times' || op === 'multiplied by') res = a * b;
    else if (op === '/' || op === 'divided by' || op === 'over') {
      if (b === 0) return 'You cannot divide by zero.';
      res = a / b;
    }
    if (res !== null && Number.isFinite(res)) {
      const formatted = Number.isInteger(res) ? String(res) : res.toFixed(2).replace(/\.?0+$/, '');
      return `That equals ${formatted}.`;
    }
  }

  return null;
}

function extractWeatherCity(text: string): { city: string | null; isWeather: boolean; tomorrow: boolean } {
  const lower = text.toLowerCase();
  const isWeather = /\b(weather|temperature|forecast|rain|raining|snow|snowing|sunny|degrees outside|hot outside|cold outside|umbrella)\b/.test(
    lower
  );
  const tomorrow = /\btomorrow\b/.test(lower);
  if (!isWeather && !tomorrow) {
    return { city: null, isWeather: false, tomorrow: false };
  }

  const inMatch = text.match(
    /\b(?:in|for|at)\s+([A-Za-z][A-Za-z\s'-]{1,36}?)(?:\s+(?:today|tomorrow|now|right now|tonight|this week))?[?.!,]*$/i
  );
  if (inMatch) {
    return { city: inMatch[1].trim(), isWeather: true, tomorrow };
  }

  // e.g. "Seattle weather"
  const beforeMatch = text.match(/^([A-Za-z][A-Za-z\s'-]{1,28}?)\s+(?:weather|forecast|temperature)\b/i);
  if (beforeMatch && !/^(what|how|the|is|today|tomorrow|current)$/i.test(beforeMatch[1].trim())) {
    return { city: beforeMatch[1].trim(), isWeather: true, tomorrow };
  }

  return { city: null, isWeather, tomorrow };
}

function extractDefinitionWord(text: string): string | null {
  const m1 = text.match(/\b(?:define|definition of|meaning of)\s+(?:the word\s+)?["']?([A-Za-z-]{2,28})["']?/i);
  if (m1) return m1[1];
  const m2 = text.match(/\bwhat does\s+["']?([A-Za-z-]{2,28})["']?\s+mean\b/i);
  if (m2) return m2[1];
  return null;
}

function looksLikeSearchableQuestion(text: string): boolean {
  const trimmed = text.trim();
  const lower = trimmed.toLowerCase();
  if (trimmed.length < 3) return false;
  if (trimmed.endsWith('?')) return true;
  if (
    /^(?:who|what|where|when|why|how|tell me about|search|look up|find|explain|is|are|was|were|can|do|does|did)\b/.test(
      lower
    )
  ) {
    return true;
  }
  const wordCount = trimmed.split(/\s+/).filter(Boolean).length;
  return wordCount >= 2;
}

export class LocalObserverBrain {
  private memory: SessionMemory = {
    userName: null,
    startedAt: Date.now(),
    lastReplyAt: 0,
    variantCounter: 0,
    topic: 'none',
    offer: 'none',
    activeRiddleIndex: 0,
    history: [],
    activeSubject: null,
    activeParagraphs: [],
    nextParagraphIndex: 0,
    activeCity: null,
    userNotes: [],
  };

  public setElderName(name: string): void {
    const trimmed = name.trim();
    this.memory.userName = trimmed || null;
  }

  private recordTurn(role: 'user' | 'assistant', text: string): void {
    this.memory.history.push({ role, text, timestamp: Date.now() });
    if (this.memory.history.length > 20) {
      this.memory.history.shift();
    }
  }

  public describeScene(vision: VisionSnapshot | null, cameraActive: boolean): string {
    if (!cameraActive || !vision) {
      return 'The camera is off right now. Turn on the camera so I can check the room.';
    }
    if (vision.lensCovered) {
      return 'The camera view looks completely dark or covered.';
    }

    const parts: string[] = [];
    const nonPerson = Array.from(
      new Set(vision.objects.filter((o) => o.label !== 'person').map((o) => o.label))
    );

    if (vision.presence === 'away') {
      parts.push('I do not see anyone in the room right now');
    } else {
      parts.push(`I can see you — posture looks ${vision.postureLabel.toLowerCase()}`);
    }

    if (nonPerson.length > 0) {
      parts.push(`with ${formatList(nonPerson.slice(0, 3).map((x) => articleFor(x)))} nearby`);
    }

    const lightSafety =
      vision.lighting === 'Dark' || vision.lighting === 'Dim'
        ? `Lighting is ${vision.lighting.toLowerCase()} (${vision.brightness}%).`
        : `Lighting is ${vision.lighting.toLowerCase()} (${vision.brightness}%).`;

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

  public createStandUpReminder(stillMinutes: number, elderName?: string): string {
    this.memory.variantCounter++;
    const name = elderName?.trim() || this.memory.userName;
    const dear = name ? `, ${name}` : '';
    const mins = Math.max(1, Math.round(stillMinutes));
    const tip = pickVariant(STANDUP_REMINDERS, this.memory.variantCounter);
    return `You have been sitting still for ${mins} minute${mins === 1 ? '' : 's'}${dear}. ${tip}`;
  }

  /**
   * Primary async conversation handler: handles immediate local safety/care commands,
   * follows multi-turn context & pronouns, and searches online directly from the browser
   * (Wikipedia, Open-Meteo weather, Free Dictionary) when webSearchEnabled is true.
   */
  public async handleUserMessageAsync(
    rawText: string,
    ctx: MessageContext
  ): Promise<BrainResponse> {
    const text = rawText.trim();
    const lower = text.toLowerCase();
    this.memory.lastReplyAt = Date.now();
    this.memory.variantCounter++;
    this.recordTurn('user', text);

    const finalize = (res: BrainResponse): BrainResponse => {
      this.recordTurn('assistant', res.reply);
      return res;
    };

    const elderName = ctx.caregiver.elderName.trim() || this.memory.userName;
    const dearName = elderName ? `, ${elderName}` : '';
    const cgName = ctx.caregiver.caregiverName.trim() || 'your caregiver';

    // ------------------------------------------------------------------------
    // 1. PRIORITY SAFETY & ALERT CONTROLS (ALWAYS INSTANT & LOCAL)
    // ------------------------------------------------------------------------
    const isDistressCall =
      /\b(help me|need help|i fell|i've fallen|i slipped|can't get up|cannot get up|hurt myself|i am hurt|i'm hurt|emergency|call 911|call ambulance|call doctor|chest pain|can't breathe)\b/.test(
        lower
      ) || /^help!?$/.test(lower);

    if (isDistressCall) {
      this.memory.topic = 'none';
      this.memory.offer = 'none';
      return finalize({
        reply: `I hear you${dearName}. Stay still and breathe slowly — activating the safety alert for ${cgName} now.`,
        speak: true,
        action: {
          type: 'escalate-help',
          reason: `Spoken request for help: "${text}"`,
        },
      });
    }

    if (ctx.alertStage === 'checking' || ctx.alertStage === 'alert') {
      const isOkayReply =
        /\b(i'm okay|i am okay|i'm ok|i am ok|i'm fine|i am fine|alright|all right|false alarm|don't worry|cancel|no need|just dropped|i'm safe|safe)\b/.test(
          lower
        );
      if (isOkayReply) {
        this.memory.topic = 'wellness';
        this.memory.offer = 'none';
        return finalize({
          reply: `Glad you are okay${dearName}. Alert canceled.`,
          speak: true,
          action: { type: 'confirm-safe' },
        });
      }
    }

    if (/\b(i stood up|i am standing|i'm standing|just stretched|i stretched|standing up|done stretching)\b/.test(lower)) {
      return finalize({
        reply: `Great job moving around${dearName}. Sitting timer reset.`,
        speak: ctx.voiceEnabled,
        action: { type: 'dismiss-standup' },
      });
    }

    if (/\b(how long.*sitting|how long.*still|sitting timer|still timer)\b/.test(lower)) {
      if (!ctx.cameraActive || !ctx.vision) {
        return finalize({
          reply: 'Turn on the camera so I can track how long you have been sitting still.',
          speak: ctx.voiceEnabled,
        });
      }
      return finalize({
        reply: `You have been sitting in one spot for ${formatDuration(ctx.vision.sedentarySeconds)}${dearName}. Stand-up reminder is set to ${ctx.caregiver.standUpReminderMinutes} minutes.`,
        speak: ctx.voiceEnabled,
      });
    }

    // ------------------------------------------------------------------------
    // 2. FOLLOW-UP TO PREVIOUS OFFER OR ACTIVE TOPIC ("yes", "no", "tell me more")
    // ------------------------------------------------------------------------
    const isAffirmative = /^(yes|yeah|yep|sure|please|okay|ok|go ahead|sounds good|yes please)[!.]*$/.test(
      lower
    );
    const isNegative = /^(no|nope|nah|no thanks|not now|never mind|skip|stop)[!.]*$/.test(lower);
    const isContinueRequest =
      /\b(tell me more|more about|keep going|go on|continue|what else|anything else|read more|next part)\b/.test(
        lower
      );

    if (isAffirmative && this.memory.offer !== 'none') {
      const offer = this.memory.offer;
      this.memory.offer = 'none';
      if (offer === 'breathing') {
        return finalize({
          reply: `Let us take three slow breaths together${dearName}.`,
          speak: ctx.voiceEnabled,
          action: { type: 'start-breathing' },
        });
      }
      if (offer === 'story') {
        this.memory.topic = 'memory';
        return finalize({
          reply: pickVariant(WARM_STORIES, this.memory.variantCounter),
          speak: ctx.voiceEnabled,
        });
      }
      if (offer === 'riddle') {
        const idx = this.memory.variantCounter % GENTLE_RIDDLES.length;
        this.memory.activeRiddleIndex = idx;
        this.memory.topic = 'riddle';
        return finalize({
          reply: `${GENTLE_RIDDLES[idx].question} Say "answer" whenever you are ready.`,
          speak: ctx.voiceEnabled,
        });
      }
      if (offer === 'caregiver-alert') {
        return finalize({
          reply: `Activating the alert for ${cgName} now. Please stay seated.`,
          speak: true,
          action: { type: 'escalate-help', reason: 'Confirmed caregiver alert after feeling dizzy' },
        });
      }
      if (offer === 'more-info' && this.memory.activeParagraphs.length > this.memory.nextParagraphIndex) {
        const nextPara = this.memory.activeParagraphs[this.memory.nextParagraphIndex++];
        const hasMore = this.memory.nextParagraphIndex < this.memory.activeParagraphs.length;
        this.memory.offer = hasMore ? 'more-info' : 'none';
        return finalize({
          reply: summarizeParagraph(nextPara, 340),
          speak: ctx.voiceEnabled,
          sourceUrl: this.memory.activeSourceUrl,
          sourceLabel: this.memory.activeSourceName,
        });
      }
    }

    if (isNegative && this.memory.offer !== 'none') {
      this.memory.offer = 'none';
      return finalize({
        reply: 'No problem. Just ask whenever you need anything.',
        speak: ctx.voiceEnabled,
      });
    }

    if (isContinueRequest && this.memory.activeSubject) {
      if (this.memory.activeParagraphs.length > this.memory.nextParagraphIndex) {
        const nextPara = this.memory.activeParagraphs[this.memory.nextParagraphIndex++];
        const hasMore = this.memory.nextParagraphIndex < this.memory.activeParagraphs.length;
        this.memory.offer = hasMore ? 'more-info' : 'none';
        return finalize({
          reply: summarizeParagraph(nextPara, 340),
          speak: ctx.voiceEnabled,
          sourceUrl: this.memory.activeSourceUrl,
          sourceLabel: this.memory.activeSourceName,
        });
      }
      return finalize({
        reply: `That is all I have loaded on ${this.memory.activeSubject}. Ask a specific question about it or try another topic.`,
        speak: ctx.voiceEnabled,
        sourceUrl: this.memory.activeSourceUrl,
        sourceLabel: this.memory.activeSourceName,
      });
    }

    if (/\b(what were we talking about|what did we talk about|recap|remind me what)\b/.test(lower)) {
      if (this.memory.activeSubject) {
        return finalize({
          reply: `We were just talking about ${this.memory.activeSubject}. Would you like to hear more about it?`,
          speak: ctx.voiceEnabled,
        });
      }
      const prevUserTurns = this.memory.history
        .filter((h) => h.role === 'user')
        .slice(-4, -1)
        .map((h) => `"${h.text}"`);
      if (prevUserTurns.length > 0) {
        return finalize({
          reply: `Earlier you mentioned ${formatList(prevUserTurns)}.`,
          speak: ctx.voiceEnabled,
        });
      }
      return finalize({
        reply: 'We just started chatting. Ask me anything you are curious about.',
        speak: ctx.voiceEnabled,
      });
    }

    // ------------------------------------------------------------------------
    // 3. LOCAL CARE, ROOM, TIMERS, BREATHING, MATH, TIME & DATE
    // ------------------------------------------------------------------------
    if (/\b(stop breathing|end breathing|enough breathing)\b/.test(lower)) {
      this.memory.offer = 'none';
      return finalize({
        reply: 'Stopped the breathing exercise.',
        speak: ctx.voiceEnabled,
        action: { type: 'stop-breathing' },
      });
    }

    if (
      /\b(breathing|breathe with me|calm me down|help me relax|anxious|anxiety|worried|nervous|scared|stressed|panic|can't sleep|cannot sleep|restless)\b/.test(
        lower
      )
    ) {
      if (/\b(breathing|breathe|relax|calm)\b/.test(lower)) {
        this.memory.offer = 'none';
        return finalize({
          reply: `Let us take three slow, gentle breaths together${dearName}.`,
          speak: ctx.voiceEnabled,
          action: { type: 'start-breathing' },
        });
      }
      this.memory.offer = 'breathing';
      return finalize({
        reply: `You are safe right here${dearName}. Would you like to do a short calming breathing exercise together?`,
        speak: ctx.voiceEnabled,
      });
    }

    if (/\b(dizzy|lightheaded|faint|spinning)\b/.test(lower)) {
      this.memory.topic = 'wellness';
      this.memory.offer = 'caregiver-alert';
      return finalize({
        reply: `Please stay seated and do not stand up quickly${dearName}. Sip some water if it is nearby. Should I alert ${cgName} for you?`,
        speak: true,
      });
    }

    if (/\b(lonely|alone|miss my|missing|bored|sad|down today|keep me company|comfortable chat)\b/.test(lower)) {
      this.memory.topic = 'lonely';
      this.memory.offer = 'story';
      const prompt = pickVariant(MEMORY_PROMPTS, this.memory.variantCounter);
      return finalize({
        reply: `I am right here with you${dearName}. ${prompt} Or say "yes" if you would like a short warm story.`,
        speak: ctx.voiceEnabled,
      });
    }

    if (/\b(story|something warm|cheer me up)\b/.test(lower)) {
      this.memory.topic = 'memory';
      this.memory.offer = 'none';
      return finalize({
        reply: pickVariant(WARM_STORIES, this.memory.variantCounter),
        speak: ctx.voiceEnabled,
      });
    }

    if (/\b(riddle|brain teaser|puzzle)\b/.test(lower)) {
      const idx = this.memory.variantCounter % GENTLE_RIDDLES.length;
      this.memory.activeRiddleIndex = idx;
      this.memory.topic = 'riddle';
      this.memory.offer = 'none';
      return finalize({
        reply: `${GENTLE_RIDDLES[idx].question} Take a guess, or say "answer".`,
        speak: ctx.voiceEnabled,
      });
    }

    if (
      this.memory.topic === 'riddle' &&
      /\b(answer|tell me|give up|don't know|clock|towel|piano|keyboard)\b/.test(lower)
    ) {
      const riddle = GENTLE_RIDDLES[this.memory.activeRiddleIndex];
      this.memory.topic = 'none';
      this.memory.offer = 'riddle';
      const guessedRight =
        (this.memory.activeRiddleIndex === 0 && lower.includes('clock')) ||
        (this.memory.activeRiddleIndex === 1 && lower.includes('towel')) ||
        (this.memory.activeRiddleIndex === 2 &&
          (lower.includes('piano') || lower.includes('keyboard')));
      return finalize({
        reply: guessedRight ? `Right! ${riddle.answer}` : `It is ${riddle.answer}`,
        speak: ctx.voiceEnabled,
      });
    }

    const nameMatch = text.match(/(?:my name is|call me)\s+([A-Za-z]{2,18})\b/i);
    if (nameMatch) {
      const captured = nameMatch[1][0].toUpperCase() + nameMatch[1].slice(1).toLowerCase();
      this.memory.userName = captured;
      return finalize({
        reply: `Nice to meet you, ${captured}. I will remember your name.`,
        speak: ctx.voiceEnabled,
      });
    }

    if (
      /\b(room safe|is it safe|check the room|check safety|what do you see|can you see me|how is the light|lighting)\b/.test(
        lower
      )
    ) {
      return finalize({
        reply: this.describeScene(ctx.vision, ctx.cameraActive),
        speak: ctx.voiceEnabled,
      });
    }

    if (/\b(take a photo|take a picture|snap a photo|capture)\b/.test(lower)) {
      if (!ctx.cameraActive) {
        return finalize({
          reply: 'Turn on the camera first to save a snapshot.',
          speak: ctx.voiceEnabled,
        });
      }
      return finalize({
        reply: 'Saved a snapshot to Captures.',
        speak: ctx.voiceEnabled,
        action: { type: 'capture-snapshot' },
      });
    }

    if (/\b(stop timer|cancel timer|cancel reminder)\b/.test(lower)) {
      return finalize({
        reply: ctx.timerActive ? 'Timer stopped.' : 'No timer is running right now.',
        speak: ctx.voiceEnabled,
        action: { type: 'stop-timer' },
      });
    }

    const timerReq = parseTimerRequest(text);
    if (timerReq) {
      return finalize({
        reply: `Set your ${timerReq.label.toLowerCase()} for ${formatDuration(timerReq.seconds)}.`,
        speak: ctx.voiceEnabled,
        action: {
          type: 'start-timer',
          seconds: timerReq.seconds,
          timerLabel: timerReq.label,
        },
      });
    }

    if (/\b(what time|current time|tell me the time)\b/.test(lower)) {
      const nowStr = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      return finalize({
        reply: `It is ${nowStr}.`,
        speak: ctx.voiceEnabled,
      });
    }

    if (/\b(what day|what date|today's date|what is today)\b/.test(lower)) {
      const dateStr = new Date().toLocaleDateString([], {
        weekday: 'long',
        month: 'long',
        day: 'numeric',
        year: 'numeric',
      });
      return finalize({
        reply: `Today is ${dateStr}.`,
        speak: ctx.voiceEnabled,
      });
    }

    const mathReply = tryLocalMathOrConversion(text);
    if (mathReply) {
      return finalize({ reply: mathReply, speak: ctx.voiceEnabled });
    }

    if (/^(hi|hello|hey|good morning|good afternoon|good evening)[!.,\s]*$/i.test(lower)) {
      const hour = new Date().getHours();
      const partOfDay = hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening';
      return finalize({
        reply: `Good ${partOfDay}${dearName}. What is on your mind?`,
        speak: ctx.voiceEnabled,
      });
    }

    if (/^(thank you|thanks|thanks a lot|appreciate it)[!.,\s]*$/i.test(lower)) {
      return finalize({
        reply: `You are welcome${dearName}.`,
        speak: ctx.voiceEnabled,
      });
    }

    // ------------------------------------------------------------------------
    // 4. CONTEXTUAL FOLLOW-UP ON ACTIVE SUBJECT (PRONOUNS / SPECIFIC QUESTIONS)
    // ------------------------------------------------------------------------
    const refersToActiveSubject =
      Boolean(this.memory.activeSubject) &&
      /\b(he|she|it|they|him|her|them|his|hers|its|their|that|there|this place|this person)\b/i.test(
        lower
      );

    // Weather follow-up ("what about tomorrow?" after asking weather for a city)
    const weatherCheck = extractWeatherCity(text);
    if (weatherCheck.isWeather || (weatherCheck.tomorrow && this.memory.activeCity)) {
      if (!ctx.webSearchEnabled) {
        return finalize({
          reply: 'Online search is turned off. Enable Web Search in Care Setup or the chat drawer to check live weather.',
          speak: ctx.voiceEnabled,
        });
      }
      const targetCity = weatherCheck.city || this.memory.activeCity;
      if (!targetCity) {
        return finalize({
          reply: 'Which city would you like me to check the weather for?',
          speak: ctx.voiceEnabled,
        });
      }
      const wResult = await searchWeatherOnline(targetCity, weatherCheck.tomorrow);
      if (wResult) {
        this.memory.activeCity = wResult.city ?? targetCity;
        this.memory.activeSubject = wResult.subject;
        this.memory.activeParagraphs = [];
        this.memory.nextParagraphIndex = 0;
        this.memory.activeSourceUrl = wResult.sourceUrl;
        this.memory.activeSourceName = wResult.sourceName;
        this.memory.topic = 'web-topic';
        this.memory.offer = 'none';
        return finalize({
          reply: wResult.answer,
          speak: ctx.voiceEnabled,
          sourceUrl: wResult.sourceUrl,
          sourceLabel: wResult.sourceName,
        });
      }
      return finalize({
        reply: `I could not find live weather for "${targetCity}". Try naming a nearby city.`,
        speak: ctx.voiceEnabled,
      });
    }

    // Dictionary lookup ("define ...", "what does ... mean?")
    const defWord = extractDefinitionWord(text);
    if (defWord && ctx.webSearchEnabled) {
      const defResult = await searchDictionaryOnline(defWord);
      if (defResult) {
        this.memory.activeSubject = defResult.subject;
        this.memory.activeParagraphs = [];
        this.memory.nextParagraphIndex = 0;
        this.memory.activeSourceUrl = defResult.sourceUrl;
        this.memory.activeSourceName = defResult.sourceName;
        this.memory.topic = 'web-topic';
        this.memory.offer = 'none';
        return finalize({
          reply: defResult.answer,
          speak: ctx.voiceEnabled,
          sourceUrl: defResult.sourceUrl,
          sourceLabel: defResult.sourceName,
        });
      }
    }

    // Check active article paragraphs first for pronoun follow-ups ("when was she born?")
    if (refersToActiveSubject && this.memory.activeParagraphs.length > 0) {
      const localMatch = findBestMatchingSentence(this.memory.activeParagraphs, text);
      if (localMatch) {
        this.memory.offer =
          this.memory.nextParagraphIndex < this.memory.activeParagraphs.length
            ? 'more-info'
            : 'none';
        return finalize({
          reply: localMatch,
          speak: ctx.voiceEnabled,
          sourceUrl: this.memory.activeSourceUrl,
          sourceLabel: this.memory.activeSourceName,
        });
      }
    }

    // ------------------------------------------------------------------------
    // 5. LIVE ONLINE KNOWLEDGE SEARCH (WIKIPEDIA VIA BROWSER CORS, NO BACKEND)
    // ------------------------------------------------------------------------
    const isPersonalStatement =
      /^(i |i'm |i am |my |we |today i )/i.test(lower) &&
      !text.endsWith('?') &&
      !/\b(want to know|wonder|wondering|search|look up|tell me about)\b/i.test(lower);

    if (ctx.webSearchEnabled && !isPersonalStatement && looksLikeSearchableQuestion(text)) {
      const queryToRun =
        refersToActiveSubject && this.memory.activeSubject
          ? `${this.memory.activeSubject} ${text}`
          : text;

      const wikiResult = await searchWikipediaOnline(queryToRun, text);
      if (wikiResult) {
        this.memory.activeSubject = wikiResult.subject;
        this.memory.activeParagraphs = wikiResult.paragraphs ?? [];
        this.memory.nextParagraphIndex = 1;
        this.memory.activeSourceUrl = wikiResult.sourceUrl;
        this.memory.activeSourceName = wikiResult.sourceName;
        this.memory.topic = 'web-topic';
        this.memory.offer =
          this.memory.activeParagraphs.length > 1 ? 'more-info' : 'none';

        return finalize({
          reply: wikiResult.answer,
          speak: ctx.voiceEnabled,
          sourceUrl: wikiResult.sourceUrl,
          sourceLabel: `${wikiResult.sourceName} · ${wikiResult.subject}`,
        });
      }
    }

    // ------------------------------------------------------------------------
    // 6. NATURAL PERSONAL CONVERSATION MEMORY (NO GENERIC "HOW CAN I HELP?")
    // ------------------------------------------------------------------------
    const likeMatch = text.match(/\b(?:i like|i love|i enjoy|my favorite .*? is)\s+([^.!?]{2,50})/i);
    if (likeMatch) {
      const thing = likeMatch[1].trim();
      this.memory.userNotes.push(thing);
      this.memory.activeSubject = thing;
      return finalize({
        reply: `It is nice that you enjoy ${thing}${dearName}. What do you like most about it?`,
        speak: ctx.voiceEnabled,
      });
    }

    if (isPersonalStatement) {
      this.memory.userNotes.push(text.slice(0, 80));
      const shortReflect = text.replace(/^i(?:'m| am)\s+/i, '').replace(/[.!?]+$/, '');
      if (/^i(?:'m| am)\s+/i.test(lower) && shortReflect.length < 48) {
        return finalize({
          reply: `Got it — you are ${shortReflect}. Tell me more if you feel like sharing.`,
          speak: ctx.voiceEnabled,
        });
      }
      return finalize({
        reply: `Thanks for sharing that${dearName}. Tell me a bit more about it.`,
        speak: ctx.voiceEnabled,
      });
    }

    if (!ctx.webSearchEnabled) {
      return finalize({
        reply: 'Web search is currently off, so I could not look that up. Turn Web Search on in the chat settings or Care Setup to answer online questions.',
        speak: ctx.voiceEnabled,
      });
    }

    return finalize({
      reply: `I searched online for "${text}" but did not find a clear match. Try rephrasing with a specific topic, place, or name.`,
      speak: ctx.voiceEnabled,
    });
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
    const elderName = ctx.caregiver.elderName.trim() || this.memory.userName;
    const dearName = elderName ? `, ${elderName}` : '';

    this.memory.variantCounter++;

    // 1. FALL DETECTION — ALWAYS ACTIVE
    if (event.type === 'fall-detected') {
      const reason = event.fallReason ?? 'Possible fall detected on camera';
      return {
        observationText: `Safety alert trigger: ${reason}.`,
        response: {
          reply: `Are you okay${dearName}? Say "I am okay" to cancel, or "help" if you need assistance.`,
          speak: true,
          action: {
            type: 'trigger-fall-check',
            reason,
          },
        },
      };
    }

    if (ctx.alertActive) {
      return { observationText: '' };
    }

    // 2. CONFIGURED STAND-UP / STILLNESS REMINDER
    if (event.type === 'standup-reminder-due') {
      const mins = event.stillMinutes ?? ctx.caregiver.standUpReminderMinutes ?? 20;
      return {
        observationText: `Seated still for ${mins} min.`,
        response: {
          reply: this.createStandUpReminder(mins, elderName ?? undefined),
          speak: ctx.voiceEnabled,
        },
      };
    }

    // Stay silent unless asked
    return { observationText: '' };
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
      return { observationText: '' };
    }

    if (event.type === 'thud') {
      const isLowOrAway =
        !ctx.vision ||
        ctx.vision.posture === 'low' ||
        ctx.vision.posture === 'horizontal' ||
        ctx.vision.presence === 'away';

      if (isLowOrAway) {
        return {
          observationText: `Heavy impact sound detected (${event.intensity}%) with low/absent posture.`,
          response: {
            reply: `I heard a heavy thud${dearName} — are you okay? Say "I am okay" to cancel.`,
            speak: true,
            action: {
              type: 'trigger-fall-check',
              reason: 'Heavy low-frequency impact sound detected',
            },
          },
        };
      }
    }

    return { observationText: '' };
  }
}
