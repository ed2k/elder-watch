import type {
  BoundingBoxNormalized,
  CenterColorInfo,
  DetectedObject,
  FallSensitivity,
  LightingCondition,
  ModelPrediction,
  PostureState,
  PresenceState,
  VisionSnapshot,
  VisualEvent,
} from '../types/observer';
import type { LocalFallFineTuner } from './fallModelTrainer';

const ANALYSIS_W = 160;
const ANALYSIS_H = 120;

interface CentroidSample {
  x: number;
  y: number;
  t: number;
  motion: number;
}

interface PostureSample {
  t: number;
  centerY: number;
  topY: number;
  bottomY: number;
  aspect: number; // width / height
  area: number;
}

interface CocoModelLike {
  detect: (
    img: HTMLVideoElement,
    maxNumBoxes?: number,
    minScore?: number
  ) => Promise<Array<{ class: string; score: number; bbox: [number, number, number, number] }>>;
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      default:
        h = (rn - gn) / d + 4;
        break;
    }
    h *= 60;
  }

  return [h, s * 100, l * 100];
}

function classifyColor(r: number, g: number, b: number): CenterColorInfo {
  const [h, s, l] = rgbToHsl(r, g, b);
  const hex =
    '#' +
    [r, g, b]
      .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0'))
      .join('');

  let name = 'gray';
  if (l < 15) {
    name = 'black';
  } else if (l > 84 && s < 22) {
    name = 'white';
  } else if (s < 14) {
    name = l < 42 ? 'dark gray' : l > 68 ? 'light gray' : 'gray';
  } else if (h < 14 || h >= 344) {
    name = l < 32 ? 'dark red' : l > 70 ? 'pink' : 'red';
  } else if (h < 38) {
    name = l < 35 ? 'brown' : 'orange';
  } else if (h < 68) {
    name = l < 38 ? 'olive' : 'yellow';
  } else if (h < 160) {
    name = l < 30 ? 'dark green' : 'green';
  } else if (h < 200) {
    name = 'teal';
  } else if (h < 252) {
    name = l < 32 ? 'navy blue' : 'blue';
  } else if (h < 296) {
    name = 'purple';
  } else {
    name = 'magenta';
  }

  return { name, hex, saturation: Math.round(s), lightness: Math.round(l) };
}

function classifyLighting(brightness: number): LightingCondition {
  if (brightness < 18) return 'Dark';
  if (brightness < 38) return 'Dim';
  if (brightness < 76) return 'Balanced';
  return 'Bright';
}

function postureLabelFor(state: PostureState): string {
  switch (state) {
    case 'upright':
      return 'Upright';
    case 'seated':
      return 'Seated / Steady';
    case 'low':
      return 'Low in Frame';
    case 'horizontal':
      return 'Horizontal / Floor';
    case 'possible-fall':
      return 'Possible Fall';
    default:
      return 'Away from View';
  }
}

export type NeuralStatus = 'idle' | 'loading' | 'ready' | 'unavailable';

export class LocalVisionEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private prevGray: Uint8Array | null = null;
  private centroidHistory: CentroidSample[] = [];
  private postureHistory: PostureSample[] = [];
  private recentFeatures: number[][] = [];
  private lastFrameTime = 0;
  private fpsSmooth = 0;

  private lastGestureAt: Record<string, number> = {};
  private lensCovered = false;
  private lensCoverStartedAt = 0;
  private presenceState: PresenceState = 'away';
  private awayStartedAt = 0;
  private stillStartedAt = Date.now();
  private lastInteractionAt = Date.now();
  private lastComfortPromptAt = 0;
  private prevLighting: LightingCondition = 'Balanced';
  private darkSince = 0;

  // Fall detection, still/sedentary watch & custom trained classifier
  private fallSensitivity: FallSensitivity = 'balanced';
  private checkInIntervalSec = 300;
  private standUpReminderEnabled = true;
  private standUpThresholdSec = 20 * 60;
  private sedentaryStartedAt = 0;
  private sedentaryAnchor: { x: number; y: number; topY: number } | null = null;
  private activeRelocateSince = 0;
  private lastStandUpReminderAt = 0;
  private dropCandidateAt = 0;
  private dropReason = '';
  private recentThudAt = 0;
  private horizontalStartedAt = 0;
  private lastFallAlertAt = 0;

  private fineTuner: LocalFallFineTuner | null = null;
  private useFineTunedModel = true;
  private customDownSmooth = 0;
  private customDownSince = 0;

  // On-device COCO-SSD object detection
  private model: CocoModelLike | null = null;
  private neuralStatus: NeuralStatus = 'idle';
  private neuralEnabled = true;
  private customModelUrl = '';
  private lastNeuralRunAt = 0;
  private neuralBusy = false;
  private currentObjects: DetectedObject[] = [];
  private objectStreak = new Map<string, number>();
  private objectAnnouncedAt = new Map<string, number>();
  private onNeuralStatusChange?: (status: NeuralStatus) => void;

  constructor(onNeuralStatusChange?: (status: NeuralStatus) => void) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = ANALYSIS_W;
    this.canvas.height = ANALYSIS_H;
    const context = this.canvas.getContext('2d', { willReadFrequently: true });
    if (!context) {
      throw new Error('Could not initialize 2D canvas context for local vision.');
    }
    this.ctx = context;
    this.onNeuralStatusChange = onNeuralStatusChange;
  }

  public getNeuralStatus(): NeuralStatus {
    return this.neuralStatus;
  }

  public setCustomModelUrl(url?: string): void {
    this.customModelUrl = (url ?? '').trim();
  }

  public setFineTuner(fineTuner: LocalFallFineTuner | null, enabled: boolean): void {
    this.fineTuner = fineTuner;
    this.useFineTunedModel = enabled;
    this.customDownSmooth = 0;
    this.customDownSince = 0;
  }

  public getRecentFeatureFrames(maxCount = 24): number[][] {
    return this.recentFeatures.slice(-maxCount).map((f) => [...f]);
  }

  public setFallSensitivity(sensitivity: FallSensitivity): void {
    this.fallSensitivity = sensitivity;
  }

  public setCheckInIntervalMinutes(minutes: number): void {
    this.checkInIntervalSec = Math.max(30, Math.round(minutes * 60));
  }

  public setStandUpReminder(enabled: boolean, minutes: number): void {
    this.standUpReminderEnabled = enabled;
    const clampedMins = Math.max(1, Math.min(180, Math.round(minutes)));
    this.standUpThresholdSec = clampedMins * 60;
  }

  public resetSedentaryTimer(snoozeSeconds?: number): void {
    const now = Date.now();
    this.sedentaryAnchor = null;
    this.activeRelocateSince = 0;
    if (typeof snoozeSeconds === 'number' && snoozeSeconds > 0) {
      // Shift start time so reminder re-fires after snoozeSeconds while preserving elapsed feel
      this.sedentaryStartedAt = now - Math.max(0, (this.standUpThresholdSec - snoozeSeconds) * 1000);
      this.lastStandUpReminderAt = now - Math.max(0, (this.standUpThresholdSec - snoozeSeconds) * 1000);
    } else {
      this.sedentaryStartedAt = now;
      this.lastStandUpReminderAt = 0;
    }
  }

  public recordVoiceOrChatInteraction(): void {
    this.lastInteractionAt = Date.now();
  }

  public notifyAcousticThud(): void {
    this.recentThudAt = Date.now();
  }

  public setNeuralEnabled(enabled: boolean): void {
    this.neuralEnabled = enabled;
    if (!enabled) {
      this.currentObjects = [];
      this.objectStreak.clear();
    } else if (this.neuralStatus === 'idle') {
      void this.loadNeuralModel();
    }
  }

  public async loadNeuralModel(forceReload = false): Promise<void> {
    if (!forceReload && (this.neuralStatus === 'loading' || this.neuralStatus === 'ready')) return;
    this.setNeuralStatus('loading');
    try {
      const tf = await import('@tensorflow/tfjs');
      await tf.ready();
      const cocoSsd = await import('@tensorflow-models/coco-ssd');
      this.model = await cocoSsd.load({
        base: 'lite_mobilenet_v2',
        modelUrl: this.customModelUrl || undefined,
      });
      this.setNeuralStatus('ready');
    } catch {
      this.model = null;
      this.setNeuralStatus('unavailable');
    }
  }

  private setNeuralStatus(status: NeuralStatus): void {
    this.neuralStatus = status;
    this.onNeuralStatusChange?.(status);
  }

  public reset(): void {
    this.prevGray = null;
    this.centroidHistory = [];
    this.postureHistory = [];
    this.recentFeatures = [];
    this.currentObjects = [];
    this.objectStreak.clear();
    this.lensCovered = false;
    this.dropCandidateAt = 0;
    this.horizontalStartedAt = 0;
    this.customDownSmooth = 0;
    this.customDownSince = 0;
    this.stillStartedAt = Date.now();
    this.sedentaryStartedAt = 0;
    this.sedentaryAnchor = null;
    this.activeRelocateSince = 0;
    this.lastStandUpReminderAt = 0;
    this.lastInteractionAt = Date.now();
    this.awayStartedAt = 0;
  }

  public processFrame(
    video: HTMLVideoElement
  ): { snapshot: VisionSnapshot; events: VisualEvent[] } | null {
    if (video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
      return null;
    }

    const now = performance.now();
    const wallNow = Date.now();
    if (this.lastFrameTime > 0) {
      const dt = Math.max(1, now - this.lastFrameTime);
      const instantFps = 1000 / dt;
      this.fpsSmooth = this.fpsSmooth === 0 ? instantFps : this.fpsSmooth * 0.82 + instantFps * 0.18;
    }
    this.lastFrameTime = now;

    this.ctx.save();
    this.ctx.scale(-1, 1);
    this.ctx.drawImage(video, -ANALYSIS_W, 0, ANALYSIS_W, ANALYSIS_H);
    this.ctx.restore();

    const imgData = this.ctx.getImageData(0, 0, ANALYSIS_W, ANALYSIS_H);
    const data = imgData.data;
    const totalPixels = ANALYSIS_W * ANALYSIS_H;
    const gray = new Uint8Array(totalPixels);

    const gridMotionSum = new Float32Array(9);
    const gridCounts = new Uint32Array(9);

    let lumaSum = 0;
    let lumaSqSum = 0;
    let motionPixels = 0;
    let motionXSum = 0;
    let motionYSum = 0;
    let upperMotionPixels = 0;
    let lowerMotionPixels = 0;

    let skinCount = 0;
    let skinMinX = ANALYSIS_W;
    let skinMaxX = 0;
    let skinMinY = ANALYSIS_H;
    let skinMaxY = 0;

    const cx0 = Math.floor(ANALYSIS_W * 0.4);
    const cx1 = Math.floor(ANALYSIS_W * 0.6);
    const cy0 = Math.floor(ANALYSIS_H * 0.4);
    const cy1 = Math.floor(ANALYSIS_H * 0.6);
    let centerR = 0;
    let centerG = 0;
    let centerB = 0;
    let centerCount = 0;

    const prev = this.prevGray;

    for (let y = 0; y < ANALYSIS_H; y++) {
      const gy = Math.min(2, Math.floor((y / ANALYSIS_H) * 3));
      for (let x = 0; x < ANALYSIS_W; x++) {
        const idx = y * ANALYSIS_W + x;
        const p = idx * 4;
        const r = data[p];
        const g = data[p + 1];
        const b = data[p + 2];

        const luma = (r * 77 + g * 150 + b * 29) >> 8;
        gray[idx] = luma;
        lumaSum += luma;
        lumaSqSum += luma * luma;

        if (x >= cx0 && x < cx1 && y >= cy0 && y < cy1) {
          centerR += r;
          centerG += g;
          centerB += b;
          centerCount++;
        }

        if ((x & 1) === 0 && (y & 1) === 0 && luma > 45) {
          const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
          const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
          if (cb >= 77 && cb <= 127 && cr >= 133 && cr <= 173) {
            skinCount++;
            if (x < skinMinX) skinMinX = x;
            if (x > skinMaxX) skinMaxX = x;
            if (y < skinMinY) skinMinY = y;
            if (y > skinMaxY) skinMaxY = y;
          }
        }

        const gx = Math.min(2, Math.floor((x / ANALYSIS_W) * 3));
        const gIdx = gy * 3 + gx;
        gridCounts[gIdx]++;

        if (prev) {
          const diff = Math.abs(luma - prev[idx]);
          if (diff > 22) {
            motionPixels++;
            motionXSum += x;
            motionYSum += y;
            if (y < ANALYSIS_H * 0.55) upperMotionPixels++;
            if (y >= ANALYSIS_H * 0.55) lowerMotionPixels++;
            gridMotionSum[gIdx] += Math.min(1, (diff - 22) / 60);
          }
        }
      }
    }

    this.prevGray = gray;

    const meanLuma = lumaSum / totalPixels;
    const variance = Math.max(0, lumaSqSum / totalPixels - meanLuma * meanLuma);
    const brightness = Math.round((meanLuma / 255) * 100);
    const lighting = classifyLighting(brightness);

    const motionPercent = Math.min(100, Math.round((motionPixels / totalPixels) * 100 * 2.8));
    const motionGrid = Array.from({ length: 9 }, (_, i) =>
      Math.min(1, gridCounts[i] > 0 ? (gridMotionSum[i] / gridCounts[i]) * 5.5 : 0)
    );

    const motionCentroid =
      motionPixels > 90
        ? {
            x: motionXSum / motionPixels / ANALYSIS_W,
            y: motionYSum / motionPixels / ANALYSIS_H,
          }
        : null;

    const centerColor = classifyColor(
      centerCount ? centerR / centerCount : 0,
      centerCount ? centerG / centerCount : 0,
      centerCount ? centerB / centerCount : 0
    );

    const skinAreaRatio = (skinCount * 4) / totalPixels;
    let skinBox: BoundingBoxNormalized | null = null;
    if (skinAreaRatio > 0.014 && skinMaxX > skinMinX && skinMaxY > skinMinY) {
      skinBox = {
        x: Math.max(0, skinMinX / ANALYSIS_W),
        y: Math.max(0, skinMinY / ANALYSIS_H),
        w: Math.min(1, (skinMaxX - skinMinX) / ANALYSIS_W),
        h: Math.min(1, (skinMaxY - skinMinY) / ANALYSIS_H),
      };
    }

    const events: VisualEvent[] = [];

    if (
      this.neuralEnabled &&
      this.model &&
      !this.neuralBusy &&
      wallNow - this.lastNeuralRunAt > 450
    ) {
      this.lastNeuralRunAt = wallNow;
      this.runNeuralDetection(video);
    }

    for (const obj of this.currentObjects) {
      if (obj.label === 'person') continue;
      const streak = this.objectStreak.get(obj.label) ?? 0;
      const lastAnnounced = this.objectAnnouncedAt.get(obj.label) ?? 0;
      if (streak >= 2 && wallNow - lastAnnounced > 24000) {
        this.objectAnnouncedAt.set(obj.label, wallNow);
        events.push({
          type: 'object-entered',
          objectLabel: obj.label,
          objectScore: obj.score,
          timestamp: wallNow,
        });
      }
    }

    const isCoveredNow = brightness < 8 && variance < 110;
    if (isCoveredNow && !this.lensCovered) {
      if (this.lensCoverStartedAt === 0) this.lensCoverStartedAt = wallNow;
      if (wallNow - this.lensCoverStartedAt > 450) {
        this.lensCovered = true;
        if (this.canTrigger('lens-covered', wallNow, 8000)) {
          events.push({ type: 'gesture', gesture: 'lens-covered', timestamp: wallNow });
        }
      }
    } else if (!isCoveredNow) {
      this.lensCoverStartedAt = 0;
      if (this.lensCovered) {
        this.lensCovered = false;
        if (this.canTrigger('lens-uncovered', wallNow, 8000)) {
          events.push({ type: 'gesture', gesture: 'lens-uncovered', timestamp: wallNow });
        }
      }
    }

    if (!isCoveredNow && lighting === 'Dark' && this.prevLighting !== 'Dark') {
      this.darkSince = wallNow;
    } else if (lighting !== 'Dark') {
      this.darkSince = 0;
    }
    if (
      this.darkSince > 0 &&
      wallNow - this.darkSince > 4000 &&
      this.canTrigger('lighting-dark', wallNow, 60000)
    ) {
      events.push({ type: 'lighting-shift', lighting: 'Dark', timestamp: wallNow });
    }
    this.prevLighting = lighting;

    const personObj = this.currentObjects.find((o) => o.label === 'person');
    const hasPersonNeural = Boolean(personObj && personObj.score >= 0.45);
    const hasVisualPresence =
      !isCoveredNow && (hasPersonNeural || skinAreaRatio > 0.018 || motionPercent > 9);

    let nextPresence: PresenceState = 'away';
    if (hasVisualPresence) {
      const personArea = personObj ? personObj.bbox[2] * personObj.bbox[3] : skinAreaRatio * 2.2;
      if (personArea > 0.44 || skinAreaRatio > 0.25) nextPresence = 'close';
      else if (personArea < 0.09 && skinAreaRatio < 0.04 && !hasPersonNeural) nextPresence = 'far';
      else nextPresence = 'present';
    }

    if (nextPresence === 'away') {
      if (this.awayStartedAt === 0) this.awayStartedAt = wallNow;
      const awaySec = (wallNow - this.awayStartedAt) / 1000;
      if (
        this.presenceState !== 'away' &&
        awaySec > 5 &&
        this.canTrigger('left-frame', wallNow, 15000)
      ) {
        this.presenceState = 'away';
        events.push({ type: 'presence-shift', gesture: 'left-frame', timestamp: wallNow });
      }
    } else {
      const wasAwaySec = this.awayStartedAt > 0 ? (wallNow - this.awayStartedAt) / 1000 : 0;
      if (this.presenceState === 'away' && wasAwaySec > 8) {
        if (this.canTrigger('returned', wallNow, 12000)) {
          events.push({
            type: 'presence-shift',
            gesture: 'returned',
            awayDurationSec: Math.round(wasAwaySec),
            timestamp: wallNow,
          });
        }
      }
      this.awayStartedAt = 0;
      this.presenceState = nextPresence;
    }

    // ------------------------------------------------------------------------
    // BUILD 18-DIMENSIONAL TEMPORAL POSTURE & MOTION FEATURE VECTOR
    // ------------------------------------------------------------------------
    const activeSubjectBox: BoundingBoxNormalized | null = personObj
      ? {
          x: personObj.bbox[0],
          y: personObj.bbox[1],
          w: personObj.bbox[2],
          h: personObj.bbox[3],
        }
      : skinBox;

    const hasBox = Boolean(!isCoveredNow && activeSubjectBox && nextPresence !== 'away');
    const boxCenterX = hasBox ? activeSubjectBox!.x + activeSubjectBox!.w * 0.5 : 0.5;
    const boxCenterY = hasBox ? activeSubjectBox!.y + activeSubjectBox!.h * 0.5 : 0.5;
    const boxTopY = hasBox ? activeSubjectBox!.y : 0.5;
    const boxBottomY = hasBox ? activeSubjectBox!.y + activeSubjectBox!.h : 0.5;
    const boxWidth = hasBox ? activeSubjectBox!.w : 0;
    const boxHeight = hasBox ? activeSubjectBox!.h : 0;
    const rawAspect = hasBox ? boxWidth / Math.max(0.05, boxHeight) : 0.6;
    const normAspect = Math.min(3, rawAspect) / 3;

    if (hasBox) {
      this.postureHistory.push({
        t: wallNow,
        centerY: boxCenterY,
        topY: boxTopY,
        bottomY: boxBottomY,
        aspect: rawAspect,
        area: boxWidth * boxHeight,
      });
      this.postureHistory = this.postureHistory.filter((s) => wallNow - s.t < 2800);
    }

    const olderSamples = this.postureHistory.filter(
      (s) => wallNow - s.t >= 380 && wallNow - s.t <= 1600
    );
    let maxDropDelta = 0;
    let deltaTopY = 0;
    let deltaAspect = 0;
    if (hasBox && olderSamples.length > 0) {
      const refSample = olderSamples[0];
      deltaTopY = boxTopY - refSample.topY;
      deltaAspect = (rawAspect - refSample.aspect) / 3;
      for (const s of olderSamples) {
        const dy = boxCenterY - s.centerY;
        if (dy > maxDropDelta) maxDropDelta = dy;
      }
    }

    // Recent stability (std of centerY over last 800ms)
    const recentPostures = this.postureHistory.filter((s) => wallNow - s.t < 800);
    let postureStability = 0;
    if (recentPostures.length >= 2) {
      const avgY = recentPostures.reduce((a, b) => a + b.centerY, 0) / recentPostures.length;
      const vSum = recentPostures.reduce((a, b) => a + (b.centerY - avgY) ** 2, 0);
      postureStability = Math.min(1, Math.sqrt(vSum / recentPostures.length) * 10);
    }

    const upperMotion = (motionGrid[0] + motionGrid[1] + motionGrid[2]) / 3;
    const middleMotion = (motionGrid[3] + motionGrid[4] + motionGrid[5]) / 3;
    const lowerMotion = (motionGrid[6] + motionGrid[7] + motionGrid[8]) / 3;
    const hasRecentThud = wallNow - this.recentThudAt < 3500;

    const featureVector: number[] = [
      hasBox ? 1 : 0, // 0: subject present
      boxCenterX, // 1: center X
      boxCenterY, // 2: center Y
      boxTopY, // 3: head/top edge Y
      boxBottomY, // 4: feet/bottom edge Y
      boxWidth, // 5: width
      boxHeight, // 6: height
      normAspect, // 7: normalized aspect ratio (w/h)/3
      Math.max(-1, Math.min(1, maxDropDelta)), // 8: max downward center drop
      Math.max(-1, Math.min(1, deltaTopY)), // 9: head/top drop delta
      Math.max(-1, Math.min(1, deltaAspect)), // 10: aspect ratio shift
      postureStability, // 11: vertical stability
      upperMotion, // 12: top-row motion
      middleMotion, // 13: mid-row motion
      lowerMotion, // 14: bottom-row motion
      motionPercent / 100, // 15: global motion
      Math.min(1, brightness / 100), // 16: room brightness
      hasRecentThud ? 1 : 0, // 17: recent low-freq thud flag
    ];

    this.recentFeatures.push(featureVector);
    if (this.recentFeatures.length > 60) {
      this.recentFeatures.shift();
    }

    // ------------------------------------------------------------------------
    // FALL DETECTION: BASE DETECTOR + FINE-TUNED FALSE-POSITIVE FILTER
    // ------------------------------------------------------------------------
    const sensitivityConfig =
      this.fallSensitivity === 'high'
        ? { dropDeltaY: 0.14, horizAspect: 1.18, lowY: 0.62, holdStillMs: 1700, customThresh: 0.68, customHoldMs: 1000 }
        : this.fallSensitivity === 'low'
          ? { dropDeltaY: 0.24, horizAspect: 1.42, lowY: 0.72, holdStillMs: 3200, customThresh: 0.84, customHoldMs: 1900 }
          : { dropDeltaY: 0.18, horizAspect: 1.28, lowY: 0.66, holdStillMs: 2400, customThresh: 0.76, customHoldMs: 1350 };

    let posture: PostureState = 'away';
    let baseRiskScore = 0;
    let baseTriggered = false;
    let baseReason = '';

    if (hasBox) {
      if (rawAspect >= sensitivityConfig.horizAspect && boxCenterY >= sensitivityConfig.lowY - 0.08) {
        posture = 'horizontal';
      } else if (boxCenterY >= sensitivityConfig.lowY) {
        posture = 'low';
      } else if (motionPercent <= 6) {
        posture = 'seated';
      } else {
        posture = 'upright';
      }

      if (maxDropDelta >= sensitivityConfig.dropDeltaY && boxCenterY > 0.54) {
        baseRiskScore += 48;
        if (this.dropCandidateAt === 0) {
          this.dropCandidateAt = wallNow;
          this.dropReason = 'Sudden downward drop detected on camera';
        }
      }

      if (posture === 'horizontal') {
        baseRiskScore += 36;
        if (this.horizontalStartedAt === 0) this.horizontalStartedAt = wallNow;
      } else {
        this.horizontalStartedAt = 0;
      }

      const downwardBurst =
        motionCentroid &&
        motionCentroid.y > 0.62 &&
        lowerMotionPixels > upperMotionPixels * 1.4 &&
        motionPercent > 24;
      if (downwardBurst) baseRiskScore += 22;
      if (hasRecentThud) {
        baseRiskScore += 32;
        if (this.dropCandidateAt === 0 && (posture === 'low' || posture === 'horizontal')) {
          this.dropCandidateAt = wallNow;
          this.dropReason = 'Heavy impact sound paired with low posture';
        }
      }

      if (this.dropCandidateAt > 0 && boxCenterY < 0.48 && posture === 'upright') {
        this.dropCandidateAt = 0;
      }

      const sustainedDrop =
        this.dropCandidateAt > 0 &&
        wallNow - this.dropCandidateAt >= sensitivityConfig.holdStillMs &&
        (posture === 'low' || posture === 'horizontal') &&
        motionPercent < 14;

      const sustainedHorizontal =
        this.horizontalStartedAt > 0 &&
        wallNow - this.horizontalStartedAt >= sensitivityConfig.holdStillMs + 1400 &&
        motionPercent < 10;

      const immediateImpactFall =
        hasRecentThud && maxDropDelta >= sensitivityConfig.dropDeltaY * 0.85;

      if (sustainedDrop || sustainedHorizontal || immediateImpactFall) {
        baseTriggered = true;
        baseRiskScore = Math.min(100, Math.max(82, baseRiskScore));
        baseReason = immediateImpactFall
          ? 'Sudden downward drop with loud impact sound'
          : sustainedHorizontal
            ? 'Person appears horizontal and still in lower frame'
            : this.dropReason || 'Sudden downward drop followed by stillness';
      }
    } else if (!isCoveredNow && this.dropCandidateAt > 0) {
      const lastKnown = this.postureHistory[this.postureHistory.length - 1];
      if (
        lastKnown &&
        lastKnown.bottomY > 0.82 &&
        wallNow - this.dropCandidateAt >= sensitivityConfig.holdStillMs &&
        wallNow - this.dropCandidateAt < 8000
      ) {
        baseTriggered = true;
        baseRiskScore = 88;
        baseReason = 'Rapid drop below the bottom edge of camera view';
      }
    }

    baseRiskScore = Math.min(100, Math.round(baseRiskScore));

    // Apply fine-tuned neural verifier when loaded & enabled
    const finePred =
      this.useFineTunedModel && this.fineTuner?.isLoaded() && !isCoveredNow
        ? this.fineTuner.predict(featureVector)
        : null;

    let fallRiskScore = baseRiskScore;
    let prediction: ModelPrediction;

    if (finePred) {
      this.customDownSmooth = this.customDownSmooth * 0.72 + finePred.fallProb * 0.28;
      fallRiskScore = Math.round(this.customDownSmooth * 100);

      let suppressedFalsePositive = false;

      if (baseTriggered && this.customDownSmooth < 0.45) {
        // Fine-tuned model recognizes this room posture as a previously labeled false positive!
        suppressedFalsePositive = true;
        this.dropCandidateAt = 0;
        this.horizontalStartedAt = 0;
      } else if (baseTriggered && wallNow - this.lastFallAlertAt > 20000) {
        this.lastFallAlertAt = wallNow;
        this.dropCandidateAt = 0;
        this.horizontalStartedAt = 0;
        this.customDownSince = 0;
        posture = 'possible-fall';
        events.push({
          type: 'fall-detected',
          gesture: 'fall-suspected',
          fallReason: `${baseReason} (verified ${fallRiskScore}% by fine-tuned model)`,
          fallConfidence: fallRiskScore,
          detectorSource: 'fine-tuned',
          timestamp: wallNow,
        });
      } else if (this.customDownSmooth >= sensitivityConfig.customThresh) {
        if (this.customDownSince === 0) this.customDownSince = wallNow;
        if (
          wallNow - this.customDownSince >= sensitivityConfig.customHoldMs &&
          wallNow - this.lastFallAlertAt > 20000
        ) {
          this.lastFallAlertAt = wallNow;
          this.customDownSince = 0;
          posture = 'possible-fall';
          events.push({
            type: 'fall-detected',
            gesture: 'fall-suspected',
            fallReason: `Fine-tuned local model detected fall posture (${fallRiskScore}% confidence)`,
            fallConfidence: fallRiskScore,
            detectorSource: 'fine-tuned',
            timestamp: wallNow,
          });
        }
      } else {
        this.customDownSince = 0;
      }

      prediction = {
        fallProb: this.customDownSmooth,
        safeProb: 1 - this.customDownSmooth,
        suppressedFalsePositive,
        source: 'fine-tuned',
      };
    } else {
      if (baseTriggered && wallNow - this.lastFallAlertAt > 20000) {
        this.lastFallAlertAt = wallNow;
        this.dropCandidateAt = 0;
        this.horizontalStartedAt = 0;
        posture = 'possible-fall';
        events.push({
          type: 'fall-detected',
          gesture: 'fall-suspected',
          fallReason: baseReason,
          fallConfidence: baseRiskScore,
          detectorSource: 'base',
          timestamp: wallNow,
        });
      }

      const pFall = baseRiskScore / 100;
      prediction = {
        fallProb: pFall,
        safeProb: 1 - pFall,
        suppressedFalsePositive: false,
        source: 'base',
      };
    }

    // Gesture classification (wave)
    if (motionCentroid && !isCoveredNow) {
      this.centroidHistory.push({
        x: motionCentroid.x,
        y: motionCentroid.y,
        t: wallNow,
        motion: motionPercent,
      });
    }
    this.centroidHistory = this.centroidHistory.filter((s) => wallNow - s.t < 1200);

    let detectedGestureLabel = '';
    if (this.centroidHistory.length >= 6 && !isCoveredNow) {
      let signChanges = 0;
      let prevDir = 0;
      let totalLateralTravel = 0;

      for (let i = 1; i < this.centroidHistory.length; i++) {
        const dx = this.centroidHistory[i].x - this.centroidHistory[i - 1].x;
        totalLateralTravel += Math.abs(dx);
        if (Math.abs(dx) > 0.032) {
          const dir = dx > 0 ? 1 : -1;
          if (prevDir !== 0 && dir !== prevDir) signChanges++;
          prevDir = dir;
        }
      }

      const upperRatio = motionPixels > 0 ? upperMotionPixels / motionPixels : 0;
      if (signChanges >= 2 && totalLateralTravel > 0.24 && upperRatio > 0.5) {
        detectedGestureLabel = 'Waving';
        if (this.canTrigger('wave', wallNow, 8000)) {
          events.push({ type: 'gesture', gesture: 'wave', timestamp: wallNow });
        }
      }
    }

    if (motionPercent <= 6 && nextPresence !== 'away') {
      // still
    } else {
      this.stillStartedAt = wallNow;
    }

    const stillSeconds =
      nextPresence !== 'away' && motionPercent <= 6
        ? Math.floor((wallNow - this.stillStartedAt) / 1000)
        : 0;
    const awaySeconds =
      this.awayStartedAt > 0 ? Math.floor((wallNow - this.awayStartedAt) / 1000) : 0;

    // ------------------------------------------------------------------------
    // STILL / SEDENTARY SITTING DETECTION (tolerates minor hand/head movement)
    // ------------------------------------------------------------------------
    if (isCoveredNow || nextPresence === 'away') {
      if (awaySeconds >= 4) {
        // Left the room/seat -> reset sedentary timer cleanly
        this.sedentaryStartedAt = 0;
        this.sedentaryAnchor = null;
        this.activeRelocateSince = 0;
      }
    } else if (posture !== 'possible-fall') {
      if (this.sedentaryStartedAt === 0) {
        this.sedentaryStartedAt = wallNow;
        this.sedentaryAnchor = hasBox ? { x: boxCenterX, y: boxCenterY, topY: boxTopY } : null;
        this.activeRelocateSince = 0;
      } else {
        let movingOrStanding = motionPercent >= 22;
        if (hasBox && this.sedentaryAnchor) {
          const dist = Math.hypot(
            boxCenterX - this.sedentaryAnchor.x,
            boxCenterY - this.sedentaryAnchor.y
          );
          const stoodUpRise = this.sedentaryAnchor.topY - boxTopY >= 0.12 && posture === 'upright';
          if (dist >= 0.18 || stoodUpRise) {
            movingOrStanding = true;
          } else {
            // Gently adapt anchor to slow posture drift while seated
            this.sedentaryAnchor = {
              x: this.sedentaryAnchor.x * 0.985 + boxCenterX * 0.015,
              y: this.sedentaryAnchor.y * 0.985 + boxCenterY * 0.015,
              topY: this.sedentaryAnchor.topY * 0.985 + boxTopY * 0.015,
            };
          }
        } else if (hasBox && !this.sedentaryAnchor) {
          this.sedentaryAnchor = { x: boxCenterX, y: boxCenterY, topY: boxTopY };
        }

        if (movingOrStanding) {
          if (this.activeRelocateSince === 0) this.activeRelocateSince = wallNow;
          if (wallNow - this.activeRelocateSince >= 2000) {
            // Sustained stand-up or active walking/stretching -> reset timer
            this.sedentaryStartedAt = wallNow;
            this.sedentaryAnchor = hasBox ? { x: boxCenterX, y: boxCenterY, topY: boxTopY } : null;
            this.activeRelocateSince = 0;
            this.lastStandUpReminderAt = 0;
          }
        } else {
          this.activeRelocateSince = 0;
        }
      }
    }

    const sedentarySeconds =
      nextPresence !== 'away' && !isCoveredNow && this.sedentaryStartedAt > 0
        ? Math.floor((wallNow - this.sedentaryStartedAt) / 1000)
        : 0;

    if (
      this.standUpReminderEnabled &&
      nextPresence !== 'away' &&
      !isCoveredNow &&
      posture !== 'possible-fall' &&
      sedentarySeconds >= this.standUpThresholdSec
    ) {
      const repeatCooldownMs = Math.max(300_000, this.standUpThresholdSec * 1000);
      if (this.lastStandUpReminderAt === 0 || wallNow - this.lastStandUpReminderAt >= repeatCooldownMs) {
        this.lastStandUpReminderAt = wallNow;
        events.push({
          type: 'standup-reminder-due',
          stillMinutes: Math.max(1, Math.round(sedentarySeconds / 60)),
          timestamp: wallNow,
        });
      }
    }

    if (nextPresence === 'away') {
      this.lastInteractionAt = wallNow;
    }
    const quietAloneSeconds =
      nextPresence !== 'away' ? Math.floor((wallNow - this.lastInteractionAt) / 1000) : 0;

    if (
      nextPresence !== 'away' &&
      posture !== 'possible-fall' &&
      quietAloneSeconds >= this.checkInIntervalSec &&
      wallNow - this.lastComfortPromptAt >= this.checkInIntervalSec * 1000
    ) {
      this.lastComfortPromptAt = wallNow;
      this.lastInteractionAt = wallNow;
      events.push({
        type: 'comfort-checkin-due',
        quietMinutes: Math.max(1, Math.round(quietAloneSeconds / 60)),
        timestamp: wallNow,
      });
    }

    let activityLabel = 'Calm';
    if (posture === 'possible-fall') activityLabel = 'Possible fall';
    else if (isCoveredNow) activityLabel = 'Lens covered';
    else if (detectedGestureLabel) activityLabel = detectedGestureLabel;
    else if (nextPresence === 'away') activityLabel = 'No one in view';
    else if (motionPercent > 36) activityLabel = 'Active movement';
    else if (motionPercent > 12) activityLabel = 'Moving';
    else if (stillSeconds >= 20) activityLabel = 'Resting quietly';
    else activityLabel = 'Steady';

    return {
      snapshot: {
        timestamp: wallNow,
        fps: Math.round(this.fpsSmooth),
        motionPercent,
        motionGrid,
        brightness,
        lighting,
        presence: nextPresence,
        posture,
        postureLabel: postureLabelFor(posture),
        activityLabel,
        skinBox,
        motionCentroid,
        centerColor,
        objects: this.currentObjects,
        lensCovered: isCoveredNow,
        stillSeconds,
        sedentarySeconds,
        awaySeconds,
        quietAloneSeconds,
        fallRiskScore,
        featureVector,
        prediction,
      },
      events,
    };
  }

  private async runNeuralDetection(video: HTMLVideoElement): Promise<void> {
    if (!this.model || this.neuralBusy) return;
    this.neuralBusy = true;
    try {
      const predictions = await this.model.detect(video, 8, 0.5);
      const vw = video.videoWidth || 640;
      const vh = video.videoHeight || 480;

      const mapped: DetectedObject[] = predictions.map((p) => {
        const [bx, by, bw, bh] = p.bbox;
        const normW = Math.min(1, bw / vw);
        const normH = Math.min(1, bh / vh);
        const normX = Math.max(0, 1 - (bx + bw) / vw);
        const normY = Math.max(0, by / vh);
        return {
          label: p.class,
          score: p.score,
          bbox: [normX, normY, normW, normH],
        };
      });

      this.currentObjects = mapped;

      const presentLabels = new Set(mapped.map((m) => m.label));
      for (const label of presentLabels) {
        this.objectStreak.set(label, (this.objectStreak.get(label) ?? 0) + 1);
      }
      for (const key of Array.from(this.objectStreak.keys())) {
        if (!presentLabels.has(key)) {
          this.objectStreak.delete(key);
        }
      }
    } catch {
      // Ignore transient errors
    } finally {
      this.neuralBusy = false;
    }
  }

  private canTrigger(key: string, now: number, cooldownMs: number): boolean {
    const prev = this.lastGestureAt[key] ?? 0;
    if (now - prev < cooldownMs) return false;
    this.lastGestureAt[key] = now;
    return true;
  }
}
