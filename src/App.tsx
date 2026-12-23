import { useCallback, useEffect, useRef, useState } from 'react';
import { CameraStage } from './components/CameraStage';
import { CapturesGallery } from './components/CapturesGallery';
import { CareSetup } from './components/CareSetup';
import { FineTuneReview } from './components/FineTuneReview';
import { ObservationPanel } from './components/ObservationPanel';
import { SafetyBanner } from './components/SafetyBanner';
import { VoiceGuide } from './components/VoiceGuide';
import { LocalAudioEngine } from './engines/audioEngine';
import {
  clearAllCapturedEvents,
  deleteCapturedEvent,
  FEATURE_DIM,
  loadCapturedEvents,
  LocalFallFineTuner,
  saveCapturedEvent,
  updateCapturedEventStatus,
} from './engines/fallModelTrainer';
import { LocalObserverBrain } from './engines/localBrain';
import { LocalVisionEngine, type NeuralStatus } from './engines/visionEngine';
import type {
  AudioMetrics,
  BrainAction,
  BreathingState,
  CapturedFallEvent,
  CaregiverConfig,
  FallReviewStatus,
  FeedEntry,
  FineTuneMeta,
  FocusTimerState,
  ObserverMode,
  SafetyAlertState,
  SnapshotItem,
  StandUpReminderState,
  TrainingEpochMetric,
  VisionSnapshot,
  VoiceSettings,
} from './types/observer';

type ActiveTab = 'monitor' | 'finetune' | 'captures' | 'setup' | 'guide';

const STORAGE_VOICE_KEY = 'localsight.voiceSettings.v2';
const STORAGE_MODE_KEY = 'localsight.mode.v2';
const STORAGE_CARE_KEY = 'localsight.careConfig.v1';

const DEFAULT_AUDIO: AudioMetrics = {
  level: 0,
  db: -60,
  bins: Array.from({ length: 24 }, () => 0),
  isVoiceActive: false,
};

const DEFAULT_VOICE: VoiceSettings = {
  enabled: true,
  voiceURI: '',
  rate: 0.95,
  pitch: 1.0,
  proactivity: 'medium',
};

const DEFAULT_CARE: CaregiverConfig = {
  elderName: '',
  caregiverName: 'Family Caregiver',
  caregiverRelation: 'Family',
  caregiverPhone: '',
  careNotes: '',
  checkInMinutes: 5,
  standUpReminderEnabled: true,
  standUpReminderMinutes: 20,
  webSearchEnabled: true,
  fallSensitivity: 'balanced',
  countdownDuration: 30,
};

const DEFAULT_TIMER: FocusTimerState = {
  active: false,
  label: 'Reminder',
  totalSeconds: 0,
  remainingSeconds: 0,
};

const DEFAULT_ALERT: SafetyAlertState = {
  stage: 'none',
  reason: '',
  triggeredAt: 0,
  countdownSeconds: 30,
  alarmMuted: false,
};

const DEFAULT_BREATHING: BreathingState = {
  active: false,
  phase: 'inhale',
  phaseSecondsLeft: 4,
  cycle: 1,
  totalCycles: 3,
};

const DEFAULT_STANDUP: StandUpReminderState = {
  active: false,
  stillMinutes: 20,
  triggeredAt: 0,
};

function loadSavedVoice(): VoiceSettings {
  try {
    const raw = localStorage.getItem(STORAGE_VOICE_KEY);
    if (!raw) return DEFAULT_VOICE;
    return { ...DEFAULT_VOICE, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_VOICE;
  }
}

function loadSavedMode(): ObserverMode {
  try {
    const raw = localStorage.getItem(STORAGE_MODE_KEY);
    if (raw === 'care' || raw === 'safety' || raw === 'comfort') return raw;
  } catch {
    // ignore
  }
  return 'care';
}

function loadSavedCare(): CaregiverConfig {
  try {
    const raw = localStorage.getItem(STORAGE_CARE_KEY);
    if (!raw) return DEFAULT_CARE;
    return { ...DEFAULT_CARE, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_CARE;
  }
}

function makeId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('monitor');

  // Hardware & sensor state
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const [micActive, setMicActive] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [permissionError, setPermissionError] = useState<string | null>(null);
  const [speechSupported, setSpeechSupported] = useState(true);

  // Vision & audio telemetry
  const [vision, setVision] = useState<VisionSnapshot | null>(null);
  const [audio, setAudio] = useState<AudioMetrics>(DEFAULT_AUDIO);
  const [neuralStatus, setNeuralStatus] = useState<NeuralStatus>('idle');
  const [neuralEnabled, setNeuralEnabled] = useState(true);
  const [showBoxes, setShowBoxes] = useState(true);
  const [showMotionGrid, setShowMotionGrid] = useState(false);

  // Auto-captured detection events & local fine-tuning state
  const [capturedEvents, setCapturedEvents] = useState<CapturedFallEvent[]>([]);
  const [fineTuneMeta, setFineTuneMeta] = useState<FineTuneMeta | null>(null);
  const [useFineTunedModel, setUseFineTunedModel] = useState(true);
  const [isFineTuning, setIsFineTuning] = useState(false);
  const [trainingMetrics, setTrainingMetrics] = useState<TrainingEpochMetric[]>([]);
  const [trainingError, setTrainingError] = useState<string | null>(null);
  const [modelNotice, setModelNotice] = useState<{ type: 'ok' | 'error'; text: string } | null>(
    null
  );

  // Care preferences
  const [mode, setMode] = useState<ObserverMode>(loadSavedMode);
  const [voiceSettings, setVoiceSettings] = useState<VoiceSettings>(loadSavedVoice);
  const [careConfig, setCareConfig] = useState<CaregiverConfig>(loadSavedCare);
  const [availableVoices, setAvailableVoices] = useState<SpeechSynthesisVoice[]>([]);

  // Safety check-in, stand-up reminder & guided breathing state
  const [safetyAlert, setSafetyAlert] = useState<SafetyAlertState>(DEFAULT_ALERT);
  const [breathing, setBreathing] = useState<BreathingState>(DEFAULT_BREATHING);
  const [standUpReminder, setStandUpReminder] = useState<StandUpReminderState>(DEFAULT_STANDUP);

  // Conversation, captions, timer, captures
  const [interimTranscript, setInterimTranscript] = useState('');
  const [latestReply, setLatestReply] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [feed, setFeed] = useState<FeedEntry[]>([]);
  const [snapshots, setSnapshots] = useState<SnapshotItem[]>([]);
  const [timer, setTimer] = useState<FocusTimerState>(DEFAULT_TIMER);

  // Refs for persistent video processing, preview display, & engine instances
  const processorVideoRef = useRef<HTMLVideoElement | null>(null);
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const videoStreamRef = useRef<MediaStream | null>(null);
  const audioStreamRef = useRef<MediaStream | null>(null);
  const visionEngineRef = useRef<LocalVisionEngine | null>(null);
  const audioEngineRef = useRef<LocalAudioEngine | null>(null);
  const brainRef = useRef<LocalObserverBrain | null>(null);
  const fineTunerRef = useRef<LocalFallFineTuner | null>(null);

  const stateRef = useRef({
    activeTab,
    cameraActive,
    micActive,
    mode,
    voiceSettings,
    careConfig,
    vision,
    timer,
    safetyAlert,
    standUpReminder,
    useFineTunedModel,
  });
  stateRef.current = {
    activeTab,
    cameraActive,
    micActive,
    mode,
    voiceSettings,
    careConfig,
    vision,
    timer,
    safetyAlert,
    standUpReminder,
    useFineTunedModel,
  };

  // Persist local settings
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_VOICE_KEY, JSON.stringify(voiceSettings));
    } catch {
      // ignore
    }
  }, [voiceSettings]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_MODE_KEY, mode);
    } catch {
      // ignore
    }
  }, [mode]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_CARE_KEY, JSON.stringify(careConfig));
    } catch {
      // ignore
    }
    visionEngineRef.current?.setFallSensitivity(careConfig.fallSensitivity);
    visionEngineRef.current?.setCheckInIntervalMinutes(careConfig.checkInMinutes);
    visionEngineRef.current?.setStandUpReminder(
      careConfig.standUpReminderEnabled,
      careConfig.standUpReminderMinutes
    );
    visionEngineRef.current?.setCustomModelUrl(careConfig.customPersonModelUrl);
    brainRef.current?.setElderName(careConfig.elderName);
  }, [careConfig]);

  useEffect(() => {
    visionEngineRef.current?.setFineTuner(fineTunerRef.current, useFineTunedModel);
  }, [useFineTunedModel, fineTuneMeta]);

  const appendFeed = useCallback((entry: Omit<FeedEntry, 'id' | 'timestamp'>) => {
    setFeed((prev) => [
      ...prev.slice(-119),
      {
        ...entry,
        id: makeId(),
        timestamp: Date.now(),
      },
    ]);
  }, []);

  const speakText = useCallback((text: string) => {
    const engine = audioEngineRef.current;
    if (!engine) return;
    const vs = stateRef.current.voiceSettings;
    engine.speak(
      text,
      {
        voiceURI: vs.voiceURI || undefined,
        rate: vs.rate,
        pitch: vs.pitch,
      },
      setIsSpeaking
    );
  }, []);

  const captureThumbnailFromVideo = useCallback((): string | undefined => {
    const video = processorVideoRef.current;
    if (!video || video.videoWidth === 0) return undefined;
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 144;
    const ctx = c.getContext('2d');
    if (!ctx) return undefined;
    ctx.save();
    ctx.scale(-1, 1);
    ctx.drawImage(video, -c.width, 0, c.width, c.height);
    ctx.restore();
    return c.toDataURL('image/jpeg', 0.72);
  }, []);

  const captureSnapshot = useCallback((isSafetyCapture = false, customSummary?: string) => {
    const video = processorVideoRef.current;
    const currentVision = stateRef.current.vision;
    if (!video || !stateRef.current.cameraActive || video.videoWidth === 0) return;

    const snapCanvas = document.createElement('canvas');
    snapCanvas.width = video.videoWidth;
    snapCanvas.height = video.videoHeight;
    const ctx = snapCanvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(-1, 1);
    ctx.drawImage(video, -snapCanvas.width, 0, snapCanvas.width, snapCanvas.height);
    ctx.restore();

    const dataUrl = snapCanvas.toDataURL('image/png');
    const objects = currentVision
      ? Array.from(new Set(currentVision.objects.map((o) => o.label)))
      : [];
    const summary =
      customSummary ??
      brainRef.current?.describeScene(currentVision, true) ??
      'Local camera capture.';

    const item: SnapshotItem = {
      id: makeId(),
      dataUrl,
      timestamp: Date.now(),
      summary,
      objects,
      lighting: currentVision?.lighting ?? 'Balanced',
      centerColor: currentVision?.centerColor.name ?? 'neutral',
      isSafetyCapture,
    };

    setSnapshots((prev) => [item, ...prev.slice(0, 23)]);
  }, []);

  const handleLabelEvent = useCallback(async (id: string, status: FallReviewStatus) => {
    const updated = await updateCapturedEventStatus(id, status);
    if (updated) {
      setCapturedEvents((prev) => prev.map((e) => (e.id === id ? updated : e)));
    }
  }, []);

  const escalateToActiveAlert = useCallback(
    (reason: string) => {
      const cfg = stateRef.current.careConfig;
      const cgName = cfg.caregiverName.trim() || 'your caregiver';
      const existingEventId = stateRef.current.safetyAlert.eventId;

      if (existingEventId) {
        void handleLabelEvent(existingEventId, 'confirmed_fall');
      }

      setBreathing(DEFAULT_BREATHING);
      setSafetyAlert({
        stage: 'alert',
        reason,
        triggeredAt: Date.now(),
        countdownSeconds: 0,
        alarmMuted: false,
        eventId: existingEventId,
      });
      captureSnapshot(true, `Active Safety Alert: ${reason}`);
      audioEngineRef.current?.startAlertBeacon();

      const msg = `Safety alert is now active. Stay still and breathe slowly. Caregiver details for ${cgName} are on screen.`;
      setLatestReply(msg);
      appendFeed({ role: 'alert', text: `${reason} — Active alert sounded.`, source: 'safety' });
      speakText(msg);
    },
    [appendFeed, captureSnapshot, handleLabelEvent, speakText]
  );

  const triggerFallCheckIn = useCallback(
    (
      reason: string,
      opts?: {
        detectorScore?: number;
        detectorSource?: 'base' | 'fine-tuned';
        skipAutoSave?: boolean;
      }
    ) => {
      const cfg = stateRef.current.careConfig;
      const elder = cfg.elderName.trim();
      const dear = elder ? `, ${elder}` : '';
      const capturedFrames = visionEngineRef.current?.getRecentFeatureFrames(28) ?? [];

      // Automatically capture & persist detection event to IndexedDB whenever real frames exist
      let eventId: string | undefined;
      if (!opts?.skipAutoSave && capturedFrames.length >= 4) {
        eventId = makeId();
        const newEvent: CapturedFallEvent = {
          id: eventId,
          timestamp: Date.now(),
          reason,
          detectorScore: opts?.detectorScore ?? stateRef.current.vision?.fallRiskScore ?? 85,
          detectorSource:
            opts?.detectorSource ??
            (fineTunerRef.current?.isLoaded() && stateRef.current.useFineTunedModel
              ? 'fine-tuned'
              : 'base'),
          thumbnail: captureThumbnailFromVideo(),
          frames: capturedFrames,
          reviewStatus: 'unreviewed',
        };
        setCapturedEvents((prev) => [newEvent, ...prev]);
        void saveCapturedEvent(newEvent);
      }

      setBreathing(DEFAULT_BREATHING);
      setSafetyAlert({
        stage: 'checking',
        reason,
        triggeredAt: Date.now(),
        countdownSeconds: cfg.countdownDuration,
        alarmMuted: false,
        eventId,
      });
      captureSnapshot(true, `Fall Check-In: ${reason}`);

      const prompt = `Are you okay${dear}? ${reason}. Say "I am okay" or press the green button if you are fine. If you need help, say "help" now.`;
      setLatestReply(prompt);
      appendFeed({
        role: 'alert',
        text: eventId ? `${prompt} (Saved to Fine-Tune queue for review.)` : prompt,
        source: 'safety',
      });
      speakText(prompt);
    },
    [appendFeed, captureSnapshot, captureThumbnailFromVideo, speakText]
  );

  const confirmSafe = useCallback(() => {
    audioEngineRef.current?.stopAlertBeacon();
    setSafetyAlert(DEFAULT_ALERT);
    visionEngineRef.current?.recordVoiceOrChatInteraction();
    setLatestReply('');
    appendFeed({ role: 'system', text: 'Alert cleared.' });
  }, [appendFeed]);

  const markAlertFalsePositive = useCallback(async () => {
    const eventId = stateRef.current.safetyAlert.eventId;
    audioEngineRef.current?.stopAlertBeacon();
    setSafetyAlert(DEFAULT_ALERT);
    visionEngineRef.current?.recordVoiceOrChatInteraction();
    setLatestReply('');

    if (eventId) {
      await handleLabelEvent(eventId, 'false_positive');
      appendFeed({ role: 'system', text: 'Marked as False Positive for fine-tuning.' });
    } else {
      confirmSafe();
    }
  }, [appendFeed, confirmSafe, handleLabelEvent]);

  const startGuidedBreathing = useCallback(() => {
    setBreathing({
      active: true,
      phase: 'inhale',
      phaseSecondsLeft: 4,
      cycle: 1,
      totalCycles: 3,
    });
    if (stateRef.current.voiceSettings.enabled) {
      speakText('Breathe in slowly through your nose.');
    }
  }, [speakText]);

  const executeAction = useCallback(
    (action?: BrainAction) => {
      if (!action) return;
      switch (action.type) {
        case 'capture-snapshot':
          captureSnapshot(false);
          break;
        case 'start-timer':
          if (action.seconds && action.seconds > 0) {
            setTimer({
              active: true,
              label: action.timerLabel ?? 'Reminder',
              totalSeconds: action.seconds,
              remainingSeconds: action.seconds,
            });
          }
          break;
        case 'stop-timer':
          setTimer(DEFAULT_TIMER);
          break;
        case 'set-mode':
          if (action.mode) setMode(action.mode);
          break;
        case 'set-voice-enabled':
          if (typeof action.voiceEnabled === 'boolean') {
            setVoiceSettings((prev) => ({ ...prev, enabled: action.voiceEnabled! }));
          }
          break;
        case 'clear-log':
          setFeed([]);
          break;
        case 'trigger-fall-check':
          triggerFallCheckIn(action.reason ?? 'Possible fall detected');
          break;
        case 'escalate-help':
          escalateToActiveAlert(action.reason ?? 'Request for immediate help');
          break;
        case 'confirm-safe': {
          const evId = stateRef.current.safetyAlert.eventId;
          if (evId) {
            void handleLabelEvent(evId, 'false_positive');
          }
          audioEngineRef.current?.stopAlertBeacon();
          setSafetyAlert(DEFAULT_ALERT);
          break;
        }
        case 'start-breathing':
          startGuidedBreathing();
          break;
        case 'stop-breathing':
          setBreathing(DEFAULT_BREATHING);
          break;
        case 'dismiss-standup':
          setStandUpReminder(DEFAULT_STANDUP);
          visionEngineRef.current?.resetSedentaryTimer();
          break;
      }
    },
    [
      captureSnapshot,
      escalateToActiveAlert,
      handleLabelEvent,
      startGuidedBreathing,
      triggerFallCheckIn,
    ]
  );

  const processUserInput = useCallback(
    (text: string, source: 'voice' | 'text') => {
      const cleaned = text.trim();
      if (!cleaned || !brainRef.current) return;

      visionEngineRef.current?.recordVoiceOrChatInteraction();
      appendFeed({ role: 'user', text: cleaned, source });

      const st = stateRef.current;
      const brain = brainRef.current;
      const searchTimer = window.setTimeout(() => setIsSearching(true), 120);

      void brain
        .handleUserMessageAsync(cleaned, {
          vision: st.vision,
          cameraActive: st.cameraActive,
          mode: st.mode,
          voiceEnabled: st.voiceSettings.enabled,
          webSearchEnabled: st.careConfig.webSearchEnabled,
          alertStage: st.safetyAlert.stage,
          caregiver: st.careConfig,
          timerActive: st.timer.active,
          timerRemaining: st.timer.remainingSeconds,
        })
        .then((result) => {
          window.clearTimeout(searchTimer);
          setIsSearching(false);

          const actionSpeaks =
            result.action?.type === 'escalate-help' ||
            result.action?.type === 'trigger-fall-check';

          executeAction(result.action);
          if (!actionSpeaks) {
            setLatestReply(result.reply);
            appendFeed({
              role: 'assistant',
              text: result.reply,
              source: result.sourceUrl ? 'web' : source,
              sourceUrl: result.sourceUrl,
              sourceLabel: result.sourceLabel,
            });
            if (
              result.speak &&
              (stateRef.current.voiceSettings.enabled || result.action?.type === 'confirm-safe')
            ) {
              speakText(result.reply);
            }
          }
        })
        .catch(() => {
          window.clearTimeout(searchTimer);
          setIsSearching(false);
        });
    },
    [appendFeed, executeAction, speakText]
  );

  const triggerManualComfortChat = useCallback(() => {
    if (!brainRef.current) return;
    visionEngineRef.current?.recordVoiceOrChatInteraction();
    const line = brainRef.current.createComfortCheckIn(stateRef.current.careConfig.elderName);
    setLatestReply(line);
    appendFeed({ role: 'assistant', text: line });
    if (stateRef.current.voiceSettings.enabled) {
      speakText(line);
    }
  }, [appendFeed, speakText]);

  const triggerManualStandUpReminder = useCallback(() => {
    if (!brainRef.current) return;
    const mins = stateRef.current.careConfig.standUpReminderMinutes || 20;
    const line = brainRef.current.createStandUpReminder(
      mins,
      stateRef.current.careConfig.elderName
    );
    setStandUpReminder({ active: true, stillMinutes: mins, triggeredAt: Date.now() });
    setLatestReply(line);
    appendFeed({ role: 'assistant', text: line, source: 'camera' });
    if (stateRef.current.voiceSettings.enabled) {
      speakText(line);
    }
  }, [appendFeed, speakText]);

  const dismissStandUpReminder = useCallback(() => {
    setStandUpReminder(DEFAULT_STANDUP);
    visionEngineRef.current?.resetSedentaryTimer();
    appendFeed({ role: 'system', text: 'Stand-up reminder dismissed — sitting timer reset.' });
  }, [appendFeed]);

  const snoozeStandUpReminder = useCallback(() => {
    setStandUpReminder(DEFAULT_STANDUP);
    visionEngineRef.current?.resetSedentaryTimer(5 * 60);
    appendFeed({ role: 'system', text: 'Stand-up reminder snoozed for 5 minutes.' });
  }, [appendFeed]);

  // Initialize local engines + reload IndexedDB captured events & fine-tuned TFJS model
  useEffect(() => {
    const brain = new LocalObserverBrain();
    brain.setElderName(stateRef.current.careConfig.elderName);
    brainRef.current = brain;

    const fineTuner = new LocalFallFineTuner();
    fineTunerRef.current = fineTuner;

    const visionEngine = new LocalVisionEngine((status) => {
      setNeuralStatus(status);
    });
    visionEngine.setFallSensitivity(stateRef.current.careConfig.fallSensitivity);
    visionEngine.setCheckInIntervalMinutes(stateRef.current.careConfig.checkInMinutes);
    visionEngine.setStandUpReminder(
      stateRef.current.careConfig.standUpReminderEnabled,
      stateRef.current.careConfig.standUpReminderMinutes
    );
    visionEngine.setCustomModelUrl(stateRef.current.careConfig.customPersonModelUrl);
    visionEngineRef.current = visionEngine;

    void (async () => {
      const savedEvents = await loadCapturedEvents();
      setCapturedEvents(savedEvents);
      const savedMeta = await fineTuner.tryLoadSavedModel();
      if (savedMeta) {
        setFineTuneMeta(savedMeta);
        visionEngine.setFineTuner(fineTuner, stateRef.current.useFineTunedModel);
      }
    })();

    const audioEngine = new LocalAudioEngine({
      onInterimTranscript: (interim) => setInterimTranscript(interim),
      onFinalTranscript: (finalText) => {
        processUserInput(finalText, 'voice');
      },
      onRecognitionStatus: (listening, err) => {
        setIsListening(listening);
        if (err) {
          setPermissionError(err);
        }
      },
    });
    audioEngineRef.current = audioEngine;
    setSpeechSupported(audioEngine.speechRecognitionSupported);

    const loadVoices = () => {
      const voices = audioEngine.getVoices();
      const sorted = [...voices].sort((a, b) => {
        const aEn = a.lang.toLowerCase().startsWith('en') ? 0 : 1;
        const bEn = b.lang.toLowerCase().startsWith('en') ? 0 : 1;
        if (aEn !== bEn) return aEn - bEn;
        return a.name.localeCompare(b.name);
      });
      setAvailableVoices(sorted);
    };
    loadVoices();
    if ('speechSynthesis' in window) {
      window.speechSynthesis.onvoiceschanged = loadVoices;
    }

    return () => {
      audioEngine.dispose();
      videoStreamRef.current?.getTracks().forEach((t) => t.stop());
      audioStreamRef.current?.getTracks().forEach((t) => t.stop());
      if ('speechSynthesis' in window) {
        window.speechSynthesis.onvoiceschanged = null;
      }
    };
  }, [processUserInput]);

  // Keep Monitor preview <video> synced with the active camera stream
  useEffect(() => {
    if (activeTab === 'monitor' && cameraActive && previewVideoRef.current && cameraStream) {
      if (previewVideoRef.current.srcObject !== cameraStream) {
        previewVideoRef.current.srcObject = cameraStream;
        void previewVideoRef.current.play().catch(() => {});
      }
    }
  }, [activeTab, cameraActive, cameraStream]);

  // Fall Check-In 1-second countdown
  useEffect(() => {
    if (safetyAlert.stage !== 'checking') return;
    const id = window.setInterval(() => {
      setSafetyAlert((prev) => {
        if (prev.stage !== 'checking') return prev;
        if (prev.countdownSeconds <= 1) {
          window.setTimeout(() => {
            if (stateRef.current.safetyAlert.stage === 'checking') {
              escalateToActiveAlert(`${prev.reason} (no response during check-in)`);
            }
          }, 0);
          return { ...prev, countdownSeconds: 0 };
        }
        return { ...prev, countdownSeconds: prev.countdownSeconds - 1 };
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [safetyAlert.stage, escalateToActiveAlert]);

  // Guided Calm Breathing cadence
  useEffect(() => {
    if (!breathing.active) return;
    const id = window.setInterval(() => {
      setBreathing((prev) => {
        if (!prev.active) return prev;
        if (prev.phaseSecondsLeft > 1) {
          return { ...prev, phaseSecondsLeft: prev.phaseSecondsLeft - 1 };
        }
        if (prev.phase === 'inhale') {
          if (stateRef.current.voiceSettings.enabled) speakText('Hold gently.');
          return { ...prev, phase: 'hold', phaseSecondsLeft: 4 };
        }
        if (prev.phase === 'hold') {
          if (stateRef.current.voiceSettings.enabled) {
            speakText('Now breathe out slowly and softly.');
          }
          return { ...prev, phase: 'exhale', phaseSecondsLeft: 6 };
        }
        if (prev.cycle < prev.totalCycles) {
          if (stateRef.current.voiceSettings.enabled) speakText('Breathe in slowly again.');
          return { ...prev, phase: 'inhale', phaseSecondsLeft: 4, cycle: prev.cycle + 1 };
        }
        const finishMsg =
          'Well done. Take a moment to enjoy that calm feeling. I am right here if you would like to chat.';
        setLatestReply(finishMsg);
        appendFeed({ role: 'assistant', text: finishMsg });
        if (stateRef.current.voiceSettings.enabled) speakText(finishMsg);
        return DEFAULT_BREATHING;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [breathing.active, appendFeed, speakText]);

  // Reminder countdown timer tick
  useEffect(() => {
    if (!timer.active) return;
    const id = window.setInterval(() => {
      setTimer((prev) => {
        if (!prev.active) return prev;
        if (prev.remainingSeconds <= 1) {
          const doneMsg = `Gentle reminder: your ${prev.label.toLowerCase()} is ready.`;
          setLatestReply(doneMsg);
          appendFeed({ role: 'assistant', text: doneMsg, source: 'timer' });
          if (stateRef.current.voiceSettings.enabled) speakText(doneMsg);
          return DEFAULT_TIMER;
        }
        return { ...prev, remainingSeconds: prev.remainingSeconds - 1 };
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [timer.active, appendFeed, speakText]);

  // Persistent real-time local vision & audio monitoring loop (~18 FPS)
  useEffect(() => {
    if (!cameraActive && !micActive) return;

    let rafId = 0;
    let lastTick = 0;

    const loop = (ts: number) => {
      rafId = window.requestAnimationFrame(loop);
      if (ts - lastTick < 55) return;
      lastTick = ts;

      const st = stateRef.current;
      const alertActive = st.safetyAlert.stage !== 'none';

      // 1. Audio acoustic sampling
      if (st.micActive && audioEngineRef.current && brainRef.current) {
        const { metrics, event } = audioEngineRef.current.sampleAudio();
        setAudio(metrics);
        if (event) {
          if (event.type === 'thud') {
            visionEngineRef.current?.notifyAcousticThud();
          }
          const reaction = brainRef.current.handleAcousticEvent(event, {
            mode: st.mode,
            proactivity: st.voiceSettings.proactivity,
            voiceEnabled: st.voiceSettings.enabled,
            caregiver: st.careConfig,
            vision: st.vision,
            alertActive,
          });
          if (reaction.response) {
            appendFeed({
              role: 'observation',
              text: reaction.observationText,
              source: 'audio',
            });
            if (reaction.response.action?.type === 'trigger-fall-check') {
              triggerFallCheckIn(
                reaction.response.action.reason ?? 'Heavy impact sound detected',
                { detectorScore: event.intensity, detectorSource: 'base' }
              );
            } else {
              setLatestReply(reaction.response.reply);
              appendFeed({
                role: 'assistant',
                text: reaction.response.reply,
                source: 'audio',
              });
              if (reaction.response.speak && st.voiceSettings.enabled) {
                speakText(reaction.response.reply);
              }
            }
          }
        }
      }

      // 2. Persistent vision frame processing
      if (
        st.cameraActive &&
        processorVideoRef.current &&
        visionEngineRef.current &&
        brainRef.current
      ) {
        const res = visionEngineRef.current.processFrame(processorVideoRef.current);
        if (res) {
          setVision(res.snapshot);

          // Auto-clear stand-up banner if the elder stood up / walked away and timer reset
          if (
            st.standUpReminder.active &&
            Date.now() - st.standUpReminder.triggeredAt > 4000 &&
            res.snapshot.sedentarySeconds < 5
          ) {
            setStandUpReminder(DEFAULT_STANDUP);
          }

          for (const ev of res.events) {
            if (ev.type === 'standup-reminder-due') {
              setStandUpReminder({
                active: true,
                stillMinutes: ev.stillMinutes ?? st.careConfig.standUpReminderMinutes,
                triggeredAt: Date.now(),
              });
            }
            const reaction = brainRef.current.handleVisualEvent(ev, {
              mode: st.mode,
              proactivity: st.voiceSettings.proactivity,
              voiceEnabled: st.voiceSettings.enabled,
              caregiver: st.careConfig,
              alertActive,
            });
            if (reaction.response) {
              appendFeed({
                role: 'observation',
                text: reaction.observationText,
                source: 'camera',
              });
              if (reaction.response.action?.type === 'trigger-fall-check') {
                triggerFallCheckIn(
                  reaction.response.action.reason ?? 'Sudden drop detected on camera',
                  {
                    detectorScore: ev.fallConfidence ?? res.snapshot.fallRiskScore,
                    detectorSource: ev.detectorSource ?? 'base',
                  }
                );
              } else {
                setLatestReply(reaction.response.reply);
                appendFeed({
                  role: 'assistant',
                  text: reaction.response.reply,
                  source: 'camera',
                });
                if (reaction.response.speak && st.voiceSettings.enabled) {
                  speakText(reaction.response.reply);
                }
              }
            }
          }
        }
      }
    };

    rafId = window.requestAnimationFrame(loop);
    return () => window.cancelAnimationFrame(rafId);
  }, [cameraActive, micActive, appendFeed, speakText, triggerFallCheckIn]);

  const attachCameraStream = useCallback(
    async (stream: MediaStream) => {
      videoStreamRef.current = stream;
      setCameraStream(stream);
      if (processorVideoRef.current) {
        processorVideoRef.current.srcObject = stream;
        await processorVideoRef.current.play();
      }
      if (previewVideoRef.current) {
        previewVideoRef.current.srcObject = stream;
        await previewVideoRef.current.play().catch(() => {});
      }
      setCameraActive(true);
      if (neuralEnabled) {
        void visionEngineRef.current?.loadNeuralModel();
      }
    },
    [neuralEnabled]
  );

  const stopCamera = useCallback(() => {
    videoStreamRef.current?.getTracks().forEach((t) => t.stop());
    videoStreamRef.current = null;
    setCameraStream(null);
    if (processorVideoRef.current) processorVideoRef.current.srcObject = null;
    if (previewVideoRef.current) previewVideoRef.current.srcObject = null;
    visionEngineRef.current?.reset();
    setCameraActive(false);
    setVision(null);
  }, []);

  const stopMic = useCallback(() => {
    audioEngineRef.current?.stopListening();
    audioEngineRef.current?.detachStream();
    audioStreamRef.current?.getTracks().forEach((t) => t.stop());
    audioStreamRef.current = null;
    setMicActive(false);
    setIsListening(false);
    setInterimTranscript('');
    setAudio(DEFAULT_AUDIO);
  }, []);

  const startCameraOnly = useCallback(async () => {
    setPermissionError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setPermissionError('Camera access is not available in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
        audio: false,
      });
      await attachCameraStream(stream);
      appendFeed({ role: 'system', text: 'Local room camera watch started.' });
    } catch {
      setPermissionError('Could not access camera. Check browser permissions or try Voice Only.');
    }
  }, [appendFeed, attachCameraStream]);

  const startMicOnly = useCallback(async () => {
    setPermissionError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setPermissionError('Microphone access is not available in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
      audioStreamRef.current = stream;
      audioEngineRef.current?.attachStream(stream);
      audioEngineRef.current?.startListening();
      setMicActive(true);
      appendFeed({ role: 'system', text: 'Local voice & impact sound listener started.' });
    } catch {
      setPermissionError('Could not access microphone. Please allow microphone permission.');
    }
  }, [appendFeed]);

  const startFullSession = useCallback(async () => {
    setPermissionError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setPermissionError('Camera and microphone APIs are unavailable in this browser.');
      return;
    }
    try {
      const combined = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });

      const vTracks = combined.getVideoTracks();
      const aTracks = combined.getAudioTracks();

      if (vTracks.length > 0) {
        await attachCameraStream(new MediaStream(vTracks));
      }

      if (aTracks.length > 0) {
        const aStream = new MediaStream(aTracks);
        audioStreamRef.current = aStream;
        audioEngineRef.current?.attachStream(aStream);
        audioEngineRef.current?.startListening();
        setMicActive(true);
      }
    } catch {
      setPermissionError(
        'Camera or microphone permission was blocked. Allow access or click Start Voice Only.'
      );
    }
  }, [attachCameraStream]);

  const stopAllSession = useCallback(() => {
    stopCamera();
    stopMic();
    audioEngineRef.current?.stopAlertBeacon();
    audioEngineRef.current?.cancelSpeech();
    setSafetyAlert(DEFAULT_ALERT);
    setBreathing(DEFAULT_BREATHING);
    setStandUpReminder(DEFAULT_STANDUP);
    setIsSpeaking(false);
    appendFeed({ role: 'system', text: 'Local care watch session stopped.' });
  }, [stopCamera, stopMic, appendFeed]);

  // Warm-start local TensorFlow.js fine-tuning handler
  const handleFineTuneNow = async (epochs: number) => {
    if (!fineTunerRef.current || isFineTuning) return;
    setTrainingError(null);
    setTrainingMetrics([]);
    setIsFineTuning(true);
    try {
      const { meta, updatedEvents } = await fineTunerRef.current.fineTuneFromReviewedEvents(
        capturedEvents,
        {
          epochs,
          onEpochEnd: (metric) => {
            setTrainingMetrics((prev) => [...prev, metric]);
          },
        }
      );
      setCapturedEvents(updatedEvents);
      setFineTuneMeta(meta);
      setUseFineTunedModel(true);
      visionEngineRef.current?.setFineTuner(fineTunerRef.current, true);
      appendFeed({
        role: 'system',
        text: `Fine-tuned local model (Revision #${meta.revision}) using ${meta.falsePositiveEvents} false positive${
          meta.falsePositiveEvents === 1 ? '' : 's'
        } and ${meta.confirmedFallEvents} confirmed fall${
          meta.confirmedFallEvents === 1 ? '' : 's'
        }.`,
      });
    } catch (err) {
      setTrainingError(err instanceof Error ? err.message : 'Failed to fine-tune local model.');
    } finally {
      setIsFineTuning(false);
    }
  };

  const handleResetToBase = async () => {
    await fineTunerRef.current?.resetToBaseModel();
    setFineTuneMeta(null);
    setTrainingMetrics([]);
    visionEngineRef.current?.setFineTuner(null, false);
    appendFeed({ role: 'system', text: 'Reset detector back to default base model.' });
  };

  const handleCaptureCurrentAsFalsePositive = async () => {
    const frames = visionEngineRef.current?.getRecentFeatureFrames(28) ?? [];
    if (frames.length < 4) {
      setTrainingError('Keep the camera running for 2 seconds before capturing current pose.');
      return;
    }
    setTrainingError(null);
    const ev: CapturedFallEvent = {
      id: makeId(),
      timestamp: Date.now(),
      reason: 'Manually captured safe room posture',
      detectorScore: stateRef.current.vision?.fallRiskScore ?? 0,
      detectorSource: fineTuneMeta && useFineTunedModel ? 'fine-tuned' : 'base',
      thumbnail: captureThumbnailFromVideo(),
      frames,
      reviewStatus: 'false_positive',
    };
    await saveCapturedEvent(ev);
    setCapturedEvents((prev) => [ev, ...prev]);
    appendFeed({
      role: 'system',
      text: `Saved current safe posture (${frames.length} frames) as False Positive for fine-tuning.`,
    });
  };

  const handleExportEvents = () => {
    const payload = {
      version: 2,
      featureDim: FEATURE_DIM,
      exportedAt: new Date().toISOString(),
      events: capturedEvents,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `localsight-fall-events-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportEvents = async (file: File) => {
    setTrainingError(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as { events?: CapturedFallEvent[] };
      const incoming = Array.isArray(parsed.events) ? parsed.events : [];
      let added = 0;
      for (const item of incoming) {
        if (
          item &&
          Array.isArray(item.frames) &&
          item.frames.length > 0 &&
          Array.isArray(item.frames[0]) &&
          item.frames[0].length === FEATURE_DIM
        ) {
          const clean: CapturedFallEvent = {
            id: item.id || makeId(),
            timestamp: item.timestamp || Date.now(),
            reason: item.reason || 'Imported detection event',
            detectorScore: typeof item.detectorScore === 'number' ? item.detectorScore : 80,
            detectorSource: item.detectorSource === 'fine-tuned' ? 'fine-tuned' : 'base',
            thumbnail: item.thumbnail,
            frames: item.frames,
            reviewStatus:
              item.reviewStatus === 'false_positive' || item.reviewStatus === 'confirmed_fall'
                ? item.reviewStatus
                : 'unreviewed',
          };
          await saveCapturedEvent(clean);
          added++;
        }
      }
      if (added === 0) {
        setTrainingError('No valid captured detection events found in that JSON file.');
        return;
      }
      const reloaded = await loadCapturedEvents();
      setCapturedEvents(reloaded);
      appendFeed({
        role: 'system',
        text: `Imported ${added} detection event${added === 1 ? '' : 's'} into Fine-Tune queue.`,
      });
    } catch {
      setTrainingError('Could not parse events JSON file.');
    }
  };

  const handleReloadPersonModel = async () => {
    const engine = visionEngineRef.current;
    if (!engine) return;
    setModelNotice(null);
    engine.setCustomModelUrl(careConfig.customPersonModelUrl);
    setNeuralEnabled(true);
    engine.setNeuralEnabled(true);
    await engine.loadNeuralModel(true);
    const status = engine.getNeuralStatus();
    if (status === 'ready') {
      const msg = careConfig.customPersonModelUrl?.trim()
        ? 'Loaded custom COCO-SSD person detector successfully.'
        : 'Loaded default COCO-SSD person detector successfully.';
      setModelNotice({ type: 'ok', text: msg });
      appendFeed({ role: 'system', text: msg });
    } else {
      setModelNotice({
        type: 'error',
        text: 'Could not load person detector from that URL. Verify model.json and all 5 shard files are reachable with CORS enabled.',
      });
    }
  };

  const handleDownloadFallBundle = async () => {
    if (!fineTunerRef.current) return;
    setModelNotice(null);
    try {
      const json = await fineTunerRef.current.exportPortableBundle();
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `localsight-fall-model-r${fineTuneMeta?.revision ?? 1}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setModelNotice({
        type: 'ok',
        text: 'Downloaded portable fall model bundle (.json). Ready to commit to GitHub or import on another device.',
      });
    } catch (err) {
      setModelNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not export fall model bundle.',
      });
    }
  };

  const handleDownloadFallTfjs = async () => {
    if (!fineTunerRef.current) return;
    setModelNotice(null);
    try {
      await fineTunerRef.current.downloadTfjsFiles();
      setModelNotice({
        type: 'ok',
        text: 'Downloaded TensorFlow.js model.json and weights.bin files.',
      });
    } catch (err) {
      setModelNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not download TensorFlow.js model files.',
      });
    }
  };

  const handleImportFallBundleFile = async (file: File) => {
    if (!fineTunerRef.current) return;
    setModelNotice(null);
    try {
      const text = await file.text();
      const meta = await fineTunerRef.current.importPortableBundle(text);
      setFineTuneMeta(meta);
      setUseFineTunedModel(true);
      visionEngineRef.current?.setFineTuner(fineTunerRef.current, true);
      const msg = `Loaded custom fall model bundle (Revision #${meta.revision}) locally.`;
      setModelNotice({ type: 'ok', text: msg });
      appendFeed({ role: 'system', text: msg });
    } catch (err) {
      setModelNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not load custom model bundle.',
      });
    }
  };

  const handleLoadFallBundleUrl = async () => {
    if (!fineTunerRef.current || !careConfig.customFallModelUrl?.trim()) return;
    setModelNotice(null);
    try {
      const meta = await fineTunerRef.current.loadPortableBundleFromUrl(
        careConfig.customFallModelUrl
      );
      setFineTuneMeta(meta);
      setUseFineTunedModel(true);
      visionEngineRef.current?.setFineTuner(fineTunerRef.current, true);
      const msg = `Loaded fall model bundle (Revision #${meta.revision}) from URL.`;
      setModelNotice({ type: 'ok', text: msg });
      appendFeed({ role: 'system', text: msg });
    } catch (err) {
      setModelNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to load fall model bundle from URL.',
      });
    }
  };

  const sessionRunning = cameraActive || micActive;
  const fineTunedActive = Boolean(fineTuneMeta && useFineTunedModel);
  const attentionCount = capturedEvents.filter(
    (e) => e.reviewStatus === 'unreviewed' || !e.fineTunedAt
  ).length;

  const handleToggleAlarmMute = () => {
    setSafetyAlert((prev) => {
      const nextMuted = !prev.alarmMuted;
      if (nextMuted) audioEngineRef.current?.stopAlertBeacon();
      else audioEngineRef.current?.startAlertBeacon();
      return { ...prev, alarmMuted: nextMuted };
    });
  };

  return (
    <div className="min-h-screen bg-[#0B0E14] text-slate-100 flex flex-col">
      {/* Persistent hidden video element so local fall monitoring keeps running across tabs */}
      <video
        ref={processorVideoRef}
        autoPlay
        playsInline
        muted
        aria-hidden="true"
        className="hidden"
      />

      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-30 h-14 px-4 sm:px-6 bg-[#0B0E14]/95 backdrop-blur-xs border-b border-[#1E2534] flex items-center justify-between gap-8">
        <button
          type="button"
          onClick={() => setActiveTab('monitor')}
          className="text-lg font-semibold tracking-tight text-slate-100 hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
        >
          LocalSight
        </button>

        <nav
          aria-label="Primary"
          className="flex items-center gap-5 sm:gap-6 text-sm font-medium overflow-x-auto"
        >
          <button
            type="button"
            onClick={() => setActiveTab('monitor')}
            className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
              activeTab === 'monitor'
                ? 'text-slate-100 border-cyan-400'
                : 'text-slate-400 hover:text-slate-200 border-transparent'
            }`}
          >
            Monitor
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('finetune')}
            className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
              activeTab === 'finetune'
                ? 'text-slate-100 border-cyan-400'
                : 'text-slate-400 hover:text-slate-200 border-transparent'
            }`}
          >
            {attentionCount > 0 ? `Fine-Tune (${attentionCount})` : 'Fine-Tune'}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('captures')}
            className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
              activeTab === 'captures'
                ? 'text-slate-100 border-cyan-400'
                : 'text-slate-400 hover:text-slate-200 border-transparent'
            }`}
          >
            {snapshots.length > 0 ? `Captures (${snapshots.length})` : 'Captures'}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('setup')}
            className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
              activeTab === 'setup'
                ? 'text-slate-100 border-cyan-400'
                : 'text-slate-400 hover:text-slate-200 border-transparent'
            }`}
          >
            Care Setup
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('guide')}
            className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
              activeTab === 'guide'
                ? 'text-slate-100 border-cyan-400'
                : 'text-slate-400 hover:text-slate-200 border-transparent'
            }`}
          >
            Voice Guide
          </button>
        </nav>

        <div className="shrink-0">
          {sessionRunning ? (
            <button
              type="button"
              onClick={stopAllSession}
              className="px-4 py-1.5 text-xs font-medium rounded-md border border-rose-500/40 bg-rose-500/15 hover:bg-rose-500/25 text-rose-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Stop Watch
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void startFullSession()}
              className="px-4 py-1.5 text-xs font-medium rounded-md bg-cyan-500 hover:bg-cyan-400 text-slate-950 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Start Watching
            </button>
          )}
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 py-5">
        <SafetyBanner
          alert={safetyAlert}
          caregiver={careConfig}
          breathing={breathing}
          standUpReminder={standUpReminder}
          onConfirmSafe={confirmSafe}
          onMarkFalsePositive={() => void markAlertFalsePositive()}
          onEscalateNow={() =>
            escalateToActiveAlert(safetyAlert.reason || 'Manual emergency request')
          }
          onToggleAlarmMute={handleToggleAlarmMute}
          onStopBreathing={() => setBreathing(DEFAULT_BREATHING)}
          onDismissStandUp={dismissStandUpReminder}
          onSnoozeStandUp={snoozeStandUpReminder}
        />

        {activeTab === 'monitor' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-7 xl:col-span-8 min-w-0">
              <CameraStage
                videoRef={previewVideoRef}
                cameraActive={cameraActive}
                micActive={micActive}
                voiceEnabled={voiceSettings.enabled}
                isListening={isListening}
                isSpeaking={isSpeaking}
                speechSupported={speechSupported}
                permissionError={permissionError}
                vision={vision}
                audio={audio}
                neuralStatus={neuralStatus}
                neuralEnabled={neuralEnabled}
                showBoxes={showBoxes}
                showMotionGrid={showMotionGrid}
                mode={mode}
                fallSensitivity={careConfig.fallSensitivity}
                standUpReminderEnabled={careConfig.standUpReminderEnabled}
                standUpReminderMinutes={careConfig.standUpReminderMinutes}
                alertStage={safetyAlert.stage}
                customModelActive={fineTunedActive}
                interimTranscript={interimTranscript}
                latestReply={latestReply}
                timer={timer}
                onStartFull={() => void startFullSession()}
                onStartMicOnly={() => void startMicOnly()}
                onToggleCamera={() => {
                  if (cameraActive) stopCamera();
                  else void startCameraOnly();
                }}
                onToggleMic={() => {
                  if (micActive) stopMic();
                  else void startMicOnly();
                }}
                onToggleVoice={() =>
                  setVoiceSettings((prev) => ({ ...prev, enabled: !prev.enabled }))
                }
                onToggleBoxes={() => setShowBoxes((v) => !v)}
                onToggleMotionGrid={() => setShowMotionGrid((v) => !v)}
                onToggleNeural={() => {
                  const next = !neuralEnabled;
                  setNeuralEnabled(next);
                  visionEngineRef.current?.setNeuralEnabled(next);
                }}
                onCaptureSnapshot={() => {
                  captureSnapshot(false);
                  appendFeed({
                    role: 'system',
                    text: 'Snapshot saved locally to Captures.',
                  });
                }}
                onTestFallCheckIn={() =>
                  triggerFallCheckIn('Simulated fall check-in (dry-run test)', {
                    detectorScore: 86,
                    detectorSource: fineTunedActive ? 'fine-tuned' : 'base',
                  })
                }
                onOpenTrainer={() => setActiveTab('finetune')}
                onChangeMode={(nextMode) => {
                  setMode(nextMode);
                  appendFeed({
                    role: 'system',
                    text: `Switched to ${
                      nextMode === 'safety'
                        ? 'Safety Watch'
                        : nextMode === 'comfort'
                          ? 'Comfort Chat'
                          : 'Care & Chat'
                    } mode.`,
                  });
                }}
                onStopTimer={() => setTimer(DEFAULT_TIMER)}
              />
            </div>

            <div className="lg:col-span-5 xl:col-span-4 min-w-0">
              <ObservationPanel
                entries={feed}
                interimTranscript={interimTranscript}
                isSpeaking={isSpeaking}
                isSearching={isSearching}
                webSearchEnabled={careConfig.webSearchEnabled}
                voiceSettings={voiceSettings}
                availableVoices={availableVoices}
                onSendMessage={(text) => processUserInput(text, 'text')}
                onTriggerComfortChat={triggerManualComfortChat}
                onToggleWebSearch={() =>
                  setCareConfig((prev) => ({
                    ...prev,
                    webSearchEnabled: !prev.webSearchEnabled,
                  }))
                }
                onReplaySpeech={speakText}
                onStopSpeech={() => {
                  audioEngineRef.current?.cancelSpeech();
                  setIsSpeaking(false);
                }}
                onClearLog={() => setFeed([])}
                onUpdateVoiceSettings={(patch) =>
                  setVoiceSettings((prev) => ({ ...prev, ...patch }))
                }
              />
            </div>
          </div>
        )}

        {activeTab === 'finetune' && (
          <FineTuneReview
            events={capturedEvents}
            fineTuneMeta={fineTuneMeta}
            useFineTunedModel={useFineTunedModel}
            isFineTuning={isFineTuning}
            trainingMetrics={trainingMetrics}
            trainingError={trainingError}
            cameraActive={cameraActive}
            onLabelEvent={(id, status) => void handleLabelEvent(id, status)}
            onDeleteEvent={async (id) => {
              await deleteCapturedEvent(id);
              setCapturedEvents((prev) => prev.filter((e) => e.id !== id));
            }}
            onClearAllEvents={async () => {
              await clearAllCapturedEvents();
              setCapturedEvents([]);
            }}
            onFineTuneNow={(epochs) => void handleFineTuneNow(epochs)}
            onToggleUseFineTuned={() => setUseFineTunedModel((v) => !v)}
            onResetToBase={() => void handleResetToBase()}
            onCaptureCurrentAsFalsePositive={() => void handleCaptureCurrentAsFalsePositive()}
            onExportEvents={handleExportEvents}
            onImportEvents={(file) => void handleImportEvents(file)}
            onReturnToMonitor={() => setActiveTab('monitor')}
          />
        )}

        {activeTab === 'captures' && (
          <CapturesGallery
            snapshots={snapshots}
            onDeleteSnapshot={(id) =>
              setSnapshots((prev) => prev.filter((item) => item.id !== id))
            }
            onClearAll={() => setSnapshots([])}
            onReturnToMonitor={() => setActiveTab('monitor')}
          />
        )}

        {activeTab === 'setup' && (
          <CareSetup
            config={careConfig}
            neuralStatus={neuralStatus}
            fineTuneMeta={fineTuneMeta}
            modelNotice={modelNotice}
            onChange={(patch) => setCareConfig((prev) => ({ ...prev, ...patch }))}
            onReloadPersonModel={() => void handleReloadPersonModel()}
            onDownloadFallBundle={() => void handleDownloadFallBundle()}
            onDownloadFallTfjs={() => void handleDownloadFallTfjs()}
            onImportFallBundleFile={(file) => void handleImportFallBundleFile(file)}
            onLoadFallBundleUrl={() => void handleLoadFallBundleUrl()}
            onTestFallCheckIn={() => {
              setActiveTab('monitor');
              triggerFallCheckIn('Simulated fall check-in (from Care Setup)', {
                detectorScore: 86,
                detectorSource: fineTunedActive ? 'fine-tuned' : 'base',
              });
            }}
            onTestStandUpReminder={() => {
              setActiveTab('monitor');
              triggerManualStandUpReminder();
            }}
            onTestComfortCheckIn={() => {
              setActiveTab('monitor');
              triggerManualComfortChat();
            }}
            onReturnToMonitor={() => setActiveTab('monitor')}
          />
        )}

        {activeTab === 'guide' && (
          <VoiceGuide
            onRunCommand={(phrase) => {
              setActiveTab('monitor');
              processUserInput(phrase, 'text');
            }}
          />
        )}
      </main>
    </div>
  );
}
