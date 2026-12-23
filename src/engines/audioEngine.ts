import type { AcousticEvent, AudioMetrics } from '../types/observer';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}

interface SpeechRecognitionResultLike {
  readonly isFinal: boolean;
  readonly length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike extends Event {
  readonly resultIndex: number;
  readonly results: {
    readonly length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike extends Event {
  readonly error: string;
}

interface SpeechRecognitionLike extends EventTarget {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  onstart: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export class LocalAudioEngine {
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private timeData: Uint8Array<ArrayBuffer> | null = null;
  private freqData: Uint8Array<ArrayBuffer> | null = null;

  private rollingNoiseFloor = 6;
  private lastClapAt = 0;
  private lastThudAt = 0;
  private lastLoudAt = 0;
  private suppressedForTts = false;

  // Local alert beacon oscillator
  private alarmCtx: AudioContext | null = null;
  private alarmInterval: number | null = null;

  // Speech recognition
  private recognition: SpeechRecognitionLike | null = null;
  private shouldListen = false;
  private isRecognitionRunning = false;
  private restartTimer: number | null = null;

  private onInterimTranscript?: (text: string) => void;
  private onFinalTranscript?: (text: string) => void;
  private onRecognitionStatus?: (listening: boolean, error?: string) => void;

  public readonly speechRecognitionSupported: boolean;
  public readonly speechSynthesisSupported: boolean;

  constructor(callbacks: {
    onInterimTranscript?: (text: string) => void;
    onFinalTranscript?: (text: string) => void;
    onRecognitionStatus?: (listening: boolean, error?: string) => void;
  }) {
    this.onInterimTranscript = callbacks.onInterimTranscript;
    this.onFinalTranscript = callbacks.onFinalTranscript;
    this.onRecognitionStatus = callbacks.onRecognitionStatus;
    this.speechRecognitionSupported = Boolean(getSpeechRecognitionCtor());
    this.speechSynthesisSupported =
      typeof window !== 'undefined' && 'speechSynthesis' in window;
  }

  public attachStream(stream: MediaStream): void {
    this.detachStream();
    const audioTracks = stream.getAudioTracks();
    if (audioTracks.length === 0) return;

    const AudioCtxCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtxCtor) return;

    this.audioCtx = new AudioCtxCtor();
    this.analyser = this.audioCtx.createAnalyser();
    this.analyser.fftSize = 512;
    this.analyser.smoothingTimeConstant = 0.65;

    this.source = this.audioCtx.createMediaStreamSource(stream);
    this.source.connect(this.analyser);

    this.timeData = new Uint8Array(new ArrayBuffer(this.analyser.fftSize));
    this.freqData = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));
  }

  public detachStream(): void {
    try {
      this.source?.disconnect();
      void this.audioCtx?.close();
    } catch {
      // ignore cleanup errors
    }
    this.source = null;
    this.analyser = null;
    this.audioCtx = null;
    this.timeData = null;
    this.freqData = null;
  }

  public sampleAudio(): { metrics: AudioMetrics; event: AcousticEvent | null } {
    if (!this.analyser || !this.timeData || !this.freqData) {
      return {
        metrics: {
          level: 0,
          db: -60,
          bins: Array.from({ length: 24 }, () => 0),
          isVoiceActive: false,
        },
        event: null,
      };
    }

    if (this.audioCtx?.state === 'suspended') {
      void this.audioCtx.resume();
    }

    this.analyser.getByteTimeDomainData(this.timeData);
    this.analyser.getByteFrequencyData(this.freqData);

    let sumSq = 0;
    let peak = 0;
    for (let i = 0; i < this.timeData.length; i++) {
      const centered = (this.timeData[i] - 128) / 128;
      sumSq += centered * centered;
      const abs = Math.abs(centered);
      if (abs > peak) peak = abs;
    }
    const rms = Math.sqrt(sumSq / this.timeData.length);
    const level = Math.min(100, Math.round(rms * 260));
    const db = Math.max(-60, Math.min(0, Math.round(20 * Math.log10(Math.max(rms, 0.001)))));

    const barCount = 24;
    const bins: number[] = [];
    const stride = 4;
    for (let b = 0; b < barCount; b++) {
      let acc = 0;
      const start = b * stride;
      for (let k = 0; k < stride; k++) {
        acc += this.freqData[start + k] ?? 0;
      }
      bins.push(Math.min(1, acc / (stride * 255)));
    }

    // Low-frequency energy (bins 1..14) for heavy impact / fall thud detection
    let lowBandSum = 0;
    for (let i = 1; i <= 14 && i < this.freqData.length; i++) {
      lowBandSum += this.freqData[i];
    }
    const lowBandAvg = lowBandSum / 14;

    // High-frequency transient energy for clap / snap
    let highBandSum = 0;
    for (let i = 28; i < 96 && i < this.freqData.length; i++) {
      highBandSum += this.freqData[i];
    }
    const highBandAvg = highBandSum / 68;

    let event: AcousticEvent | null = null;
    const now = Date.now();

    if (!this.suppressedForTts) {
      // Heavy low-frequency impact / thud (dominant low band + sharp peak)
      if (
        peak > 0.62 &&
        lowBandAvg > 120 &&
        lowBandAvg > highBandAvg * 2.1 &&
        level > this.rollingNoiseFloor + 32 &&
        now - this.lastThudAt > 6000
      ) {
        this.lastThudAt = now;
        event = { type: 'thud', intensity: level, timestamp: now };
      } else if (
        peak > 0.56 &&
        highBandAvg > 54 &&
        level > this.rollingNoiseFloor + 28 &&
        now - this.lastClapAt > 5000
      ) {
        this.lastClapAt = now;
        event = { type: 'clap', intensity: level, timestamp: now };
      } else if (
        level > 82 &&
        now - this.lastLoudAt > 18000 &&
        now - this.lastThudAt > 3500 &&
        now - this.lastClapAt > 3500
      ) {
        this.lastLoudAt = now;
        event = { type: 'loud-sound', intensity: level, timestamp: now };
      }
    }

    this.rollingNoiseFloor = this.rollingNoiseFloor * 0.96 + Math.min(level, 40) * 0.04;

    return {
      metrics: {
        level,
        db,
        bins,
        isVoiceActive: level > Math.max(10, this.rollingNoiseFloor + 7),
      },
      event,
    };
  }

  /**
   * Plays a clear, repeating local two-tone care alert chime using Web Audio API.
   */
  public startAlertBeacon(): void {
    this.stopAlertBeacon();
    const AudioCtxCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtxCtor) return;

    this.alarmCtx = new AudioCtxCtor();

    const pulse = () => {
      if (!this.alarmCtx) return;
      if (this.alarmCtx.state === 'suspended') {
        void this.alarmCtx.resume();
      }
      const now = this.alarmCtx.currentTime;
      const playNote = (freq: number, startOffset: number, duration: number) => {
        if (!this.alarmCtx) return;
        const osc = this.alarmCtx.createOscillator();
        const gain = this.alarmCtx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + startOffset);
        gain.gain.setValueAtTime(0.001, now + startOffset);
        gain.gain.exponentialRampToValueAtTime(0.18, now + startOffset + 0.04);
        gain.gain.exponentialRampToValueAtTime(0.001, now + startOffset + duration);
        osc.connect(gain);
        gain.connect(this.alarmCtx.destination);
        osc.start(now + startOffset);
        osc.stop(now + startOffset + duration + 0.02);
      };
      playNote(740, 0, 0.28);
      playNote(587, 0.34, 0.32);
    };

    pulse();
    this.alarmInterval = window.setInterval(pulse, 2400);
  }

  public stopAlertBeacon(): void {
    if (this.alarmInterval !== null) {
      window.clearInterval(this.alarmInterval);
      this.alarmInterval = null;
    }
    if (this.alarmCtx) {
      try {
        void this.alarmCtx.close();
      } catch {
        // ignore
      }
      this.alarmCtx = null;
    }
  }

  public startListening(lang = 'en-US'): boolean {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      this.onRecognitionStatus?.(false, 'Speech recognition is not supported in this browser.');
      return false;
    }

    this.shouldListen = true;
    if (!this.recognition) {
      const rec = new Ctor();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = lang;

      rec.onstart = () => {
        this.isRecognitionRunning = true;
        this.onRecognitionStatus?.(true);
      };

      rec.onresult = (event) => {
        if (this.suppressedForTts) return;
        let interim = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const res = event.results[i];
          const text = res[0]?.transcript?.trim() ?? '';
          if (!text) continue;
          if (res.isFinal) {
            this.onInterimTranscript?.('');
            this.onFinalTranscript?.(text);
          } else {
            interim += (interim ? ' ' : '') + text;
          }
        }
        if (interim) {
          this.onInterimTranscript?.(interim);
        }
      };

      rec.onerror = (ev) => {
        if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
          this.shouldListen = false;
          this.isRecognitionRunning = false;
          this.onRecognitionStatus?.(false, 'Microphone speech permission was denied.');
        } else if (ev.error !== 'no-speech' && ev.error !== 'aborted') {
          this.onRecognitionStatus?.(false, `Speech error: ${ev.error}`);
        }
      };

      rec.onend = () => {
        this.isRecognitionRunning = false;
        if (this.shouldListen && !this.suppressedForTts) {
          this.scheduleRestart();
        } else {
          this.onRecognitionStatus?.(false);
        }
      };

      this.recognition = rec;
    }

    this.safeStartRecognition();
    return true;
  }

  public stopListening(): void {
    this.shouldListen = false;
    if (this.restartTimer !== null) {
      window.clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    if (this.recognition) {
      try {
        this.recognition.stop();
      } catch {
        // ignore
      }
    }
    this.isRecognitionRunning = false;
    this.onInterimTranscript?.('');
    this.onRecognitionStatus?.(false);
  }

  public setMutedForTts(muted: boolean): void {
    this.suppressedForTts = muted;
    if (muted) {
      if (this.recognition && this.isRecognitionRunning) {
        try {
          this.recognition.abort();
        } catch {
          // ignore
        }
      }
      this.onInterimTranscript?.('');
    } else if (this.shouldListen) {
      this.scheduleRestart(240);
    }
  }

  private scheduleRestart(delayMs = 350): void {
    if (this.restartTimer !== null) {
      window.clearTimeout(this.restartTimer);
    }
    this.restartTimer = window.setTimeout(() => {
      this.restartTimer = null;
      if (this.shouldListen && !this.suppressedForTts && !this.isRecognitionRunning) {
        this.safeStartRecognition();
      }
    }, delayMs);
  }

  private safeStartRecognition(): void {
    if (!this.recognition || this.isRecognitionRunning || this.suppressedForTts) return;
    try {
      this.recognition.start();
    } catch {
      // Already starting or active
    }
  }

  public getVoices(): SpeechSynthesisVoice[] {
    if (!this.speechSynthesisSupported) return [];
    return window.speechSynthesis.getVoices();
  }

  public speak(
    text: string,
    opts: { voiceURI?: string; rate?: number; pitch?: number },
    onSpeakingChange?: (speaking: boolean) => void
  ): void {
    if (!this.speechSynthesisSupported || !text.trim()) return;

    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = opts.rate ?? 0.96; // slightly calmer, clearer pace for seniors
    utterance.pitch = opts.pitch ?? 1.0;

    if (opts.voiceURI) {
      const match = window.speechSynthesis
        .getVoices()
        .find((v) => v.voiceURI === opts.voiceURI);
      if (match) utterance.voice = match;
    }

    utterance.onstart = () => {
      this.setMutedForTts(true);
      onSpeakingChange?.(true);
    };

    const finish = () => {
      onSpeakingChange?.(false);
      this.setMutedForTts(false);
    };

    utterance.onend = finish;
    utterance.onerror = finish;

    window.speechSynthesis.speak(utterance);
  }

  public cancelSpeech(): void {
    if (this.speechSynthesisSupported) {
      window.speechSynthesis.cancel();
    }
    this.setMutedForTts(false);
  }

  public dispose(): void {
    this.stopAlertBeacon();
    this.stopListening();
    this.cancelSpeech();
    this.detachStream();
  }
}
