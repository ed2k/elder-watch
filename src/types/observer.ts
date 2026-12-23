export type ObserverMode = 'care' | 'safety' | 'comfort';

export type ProactivityLevel = 'low' | 'medium' | 'high';

export type FallSensitivity = 'low' | 'balanced' | 'high';

export type LightingCondition = 'Dark' | 'Dim' | 'Balanced' | 'Bright';

export type PresenceState = 'present' | 'close' | 'far' | 'away';

export type PostureState =
  | 'upright'
  | 'seated'
  | 'low'
  | 'horizontal'
  | 'away'
  | 'possible-fall';

export type FallReviewStatus = 'unreviewed' | 'false_positive' | 'confirmed_fall';

export interface CapturedFallEvent {
  id: string;
  timestamp: number;
  reason: string;
  detectorScore: number; // 0..100 at trigger time
  detectorSource: 'base' | 'fine-tuned';
  thumbnail?: string;
  frames: number[][]; // 18-dim temporal posture/motion feature vectors
  reviewStatus: FallReviewStatus;
  fineTunedAt?: number; // set once included in a fine-tune run
}

export interface ModelPrediction {
  safeProb: number; // 0..1 probability posture is safe / false positive
  fallProb: number; // 0..1 probability posture is a genuine fall
  suppressedFalsePositive: boolean;
  source: 'fine-tuned' | 'base';
}

export interface FineTuneMeta {
  revision: number;
  trainedAt: number;
  epochs: number;
  accuracy: number;
  finalLoss: number;
  falsePositiveEvents: number;
  confirmedFallEvents: number;
  totalUserFrames: number;
  mean: number[];
  std: number[];
}

export interface TrainingEpochMetric {
  epoch: number;
  totalEpochs: number;
  loss: number;
  accuracy: number;
}

export type GestureKind =
  | 'wave'
  | 'swipe-left'
  | 'swipe-right'
  | 'lens-covered'
  | 'lens-uncovered'
  | 'lean-in'
  | 'returned'
  | 'left-frame'
  | 'still-quiet'
  | 'fall-suspected';

export interface DetectedObject {
  label: string;
  score: number;
  bbox: [number, number, number, number]; // [x, y, width, height] normalized 0..1
}

export interface BoundingBoxNormalized {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface CenterColorInfo {
  name: string;
  hex: string;
  saturation: number;
  lightness: number;
}

export interface VisionSnapshot {
  timestamp: number;
  fps: number;
  motionPercent: number; // 0..100
  motionGrid: number[]; // length 9 (3x3), each 0..1
  brightness: number; // 0..100
  lighting: LightingCondition;
  presence: PresenceState;
  posture: PostureState;
  postureLabel: string;
  activityLabel: string;
  skinBox: BoundingBoxNormalized | null;
  motionCentroid: { x: number; y: number } | null;
  centerColor: CenterColorInfo;
  objects: DetectedObject[];
  lensCovered: boolean;
  stillSeconds: number;
  sedentarySeconds: number;
  awaySeconds: number;
  quietAloneSeconds: number;
  fallRiskScore: number; // 0..100 live indicator
  featureVector: number[]; // 18-dim temporal posture/motion vector
  prediction: ModelPrediction;
}

export interface VisualEvent {
  type:
    | 'gesture'
    | 'object-entered'
    | 'lighting-shift'
    | 'presence-shift'
    | 'fall-detected'
    | 'comfort-checkin-due'
    | 'standup-reminder-due';
  gesture?: GestureKind;
  objectLabel?: string;
  objectScore?: number;
  lighting?: LightingCondition;
  awayDurationSec?: number;
  quietMinutes?: number;
  stillMinutes?: number;
  fallReason?: string;
  fallConfidence?: number;
  detectorSource?: 'base' | 'fine-tuned';
  timestamp: number;
}

export interface AudioMetrics {
  level: number; // 0..100
  db: number; // -60..0
  bins: number[]; // 24 normalized bars 0..1
  isVoiceActive: boolean;
}

export interface AcousticEvent {
  type: 'clap' | 'thud' | 'loud-sound';
  intensity: number;
  timestamp: number;
}

export type SafetyAlertStage = 'none' | 'checking' | 'alert';

export interface SafetyAlertState {
  stage: SafetyAlertStage;
  reason: string;
  triggeredAt: number;
  countdownSeconds: number;
  alarmMuted: boolean;
  eventId?: string;
}

export interface CaregiverConfig {
  elderName: string;
  caregiverName: string;
  caregiverRelation: string;
  caregiverPhone: string;
  careNotes: string;
  checkInMinutes: number;
  standUpReminderEnabled: boolean;
  standUpReminderMinutes: number;
  webSearchEnabled: boolean;
  fallSensitivity: FallSensitivity;
  countdownDuration: number;
  customPersonModelUrl?: string;
  customFallModelUrl?: string;
}

export interface StandUpReminderState {
  active: boolean;
  stillMinutes: number;
  triggeredAt: number;
}

export interface BreathingState {
  active: boolean;
  phase: 'inhale' | 'hold' | 'exhale';
  phaseSecondsLeft: number;
  cycle: number;
  totalCycles: number;
}

export type FeedEntryRole = 'user' | 'assistant' | 'observation' | 'alert' | 'system';

export interface FeedEntry {
  id: string;
  role: FeedEntryRole;
  text: string;
  timestamp: number;
  source?: 'voice' | 'text' | 'camera' | 'audio' | 'timer' | 'safety' | 'web';
  meta?: string;
  sourceUrl?: string;
  sourceLabel?: string;
}

export interface SnapshotItem {
  id: string;
  dataUrl: string;
  timestamp: number;
  summary: string;
  objects: string[];
  lighting: LightingCondition;
  centerColor: string;
  isSafetyCapture?: boolean;
}

export interface VoiceSettings {
  enabled: boolean;
  voiceURI: string;
  rate: number;
  pitch: number;
  proactivity: ProactivityLevel;
}

export interface FocusTimerState {
  active: boolean;
  label: string;
  totalSeconds: number;
  remainingSeconds: number;
}

export interface BrainAction {
  type:
    | 'capture-snapshot'
    | 'start-timer'
    | 'stop-timer'
    | 'set-mode'
    | 'set-voice-enabled'
    | 'clear-log'
    | 'trigger-fall-check'
    | 'escalate-help'
    | 'confirm-safe'
    | 'start-breathing'
    | 'stop-breathing'
    | 'dismiss-standup';
  seconds?: number;
  timerLabel?: string;
  mode?: ObserverMode;
  voiceEnabled?: boolean;
  reason?: string;
}

export interface BrainResponse {
  reply: string;
  speak: boolean;
  action?: BrainAction;
  sourceUrl?: string;
  sourceLabel?: string;
}
