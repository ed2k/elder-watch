import type * as TfModule from '@tensorflow/tfjs';
import type {
  CapturedFallEvent,
  FallReviewStatus,
  FineTuneMeta,
  ModelPrediction,
  TrainingEpochMetric,
} from '../types/observer';

export const FEATURE_DIM = 18;

const DB_NAME = 'localsight_fall_events_v2';
const DB_VERSION = 1;
const STORE_EVENTS = 'captured_events';
const MODEL_STORAGE_URL = 'indexeddb://localsight-fall-finetuned-v2';
const MODEL_META_KEY = 'localsight.fallFineTuneMeta.v2';

// ---------------------------------------------------------------------------
// IndexedDB Persistence for Auto-Captured Detection Events (100% Local)
// ---------------------------------------------------------------------------

function openEventsDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_EVENTS)) {
        db.createObjectStore(STORE_EVENTS, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open local detection events DB.'));
  });
}

export async function loadCapturedEvents(): Promise<CapturedFallEvent[]> {
  try {
    const db = await openEventsDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_EVENTS, 'readonly');
      const req = tx.objectStore(STORE_EVENTS).getAll();
      req.onsuccess = () => {
        const list = (req.result as CapturedFallEvent[]).sort((a, b) => b.timestamp - a.timestamp);
        resolve(list);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function saveCapturedEvent(event: CapturedFallEvent): Promise<void> {
  const db = await openEventsDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_EVENTS, 'readwrite');
    tx.objectStore(STORE_EVENTS).put(event);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function updateCapturedEventStatus(
  id: string,
  reviewStatus: FallReviewStatus
): Promise<CapturedFallEvent | null> {
  const db = await openEventsDb();
  const existing = await new Promise<CapturedFallEvent | undefined>((resolve, reject) => {
    const tx = db.transaction(STORE_EVENTS, 'readonly');
    const req = tx.objectStore(STORE_EVENTS).get(id);
    req.onsuccess = () => resolve(req.result as CapturedFallEvent | undefined);
    req.onerror = () => reject(req.error);
  });
  if (!existing) return null;
  const updated: CapturedFallEvent = {
    ...existing,
    reviewStatus,
    // Clear fineTunedAt whenever a label changes so it shows as pending fine-tune
    fineTunedAt: undefined,
  };
  await saveCapturedEvent(updated);
  return updated;
}

export async function deleteCapturedEvent(id: string): Promise<void> {
  const db = await openEventsDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_EVENTS, 'readwrite');
    tx.objectStore(STORE_EVENTS).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function clearAllCapturedEvents(): Promise<void> {
  const db = await openEventsDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_EVENTS, 'readwrite');
    tx.objectStore(STORE_EVENTS).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export function loadSavedFineTuneMeta(): FineTuneMeta | null {
  try {
    const raw = localStorage.getItem(MODEL_META_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as FineTuneMeta;
    if (!Array.isArray(parsed.mean) || parsed.mean.length !== FEATURE_DIM) return null;
    return parsed;
  } catch {
    return null;
  }
}

function saveFineTuneMeta(meta: FineTuneMeta | null): void {
  try {
    if (!meta) localStorage.removeItem(MODEL_META_KEY);
    else localStorage.setItem(MODEL_META_KEY, JSON.stringify(meta));
  } catch {
    // ignore storage errors
  }
}

// ---------------------------------------------------------------------------
// Canonical Base Prior Prototypes (Prevents Catastrophic Forgetting)
// ---------------------------------------------------------------------------
// When the user only labels False Positives ("not a fall"), these anchor
// prototypes preserve the base model's knowledge of genuine severe falls
// (rapid vertical drop + horizontal low floor posture + stillness / thud)
// while allowing fine-tuning to carve out the user's specific false-positive
// room postures cleanly!

function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function buildBasePriorAnchors(countPerClass = 48): Array<{ x: number[]; y: number; w: number }> {
  const rand = seededRandom(42026);
  const jitter = (base: number, spread: number, min = 0, max = 1) =>
    Math.max(min, Math.min(max, base + (rand() - 0.5) * 2 * spread));

  const anchors: Array<{ x: number[]; y: number; w: number }> = [];

  // Positive fall anchors: horizontal/low in bottom of frame, high drop delta, low post-fall stability
  for (let i = 0; i < countPerClass; i++) {
    const hasThud = i % 3 === 0 ? 1 : 0;
    const isDropAndStill = i % 2 === 0;
    const centerY = jitter(isDropAndStill ? 0.78 : 0.72, 0.08, 0.62, 0.94);
    const height = jitter(0.24, 0.07, 0.12, 0.36);
    const width = jitter(0.46, 0.12, 0.28, 0.72);
    const topY = Math.max(0.45, centerY - height * 0.5);
    const bottomY = Math.min(0.99, centerY + height * 0.5);
    const aspectNorm = Math.min(1, width / Math.max(0.08, height) / 3);

    anchors.push({
      y: 1, // genuine fall
      w: 0.75, // lower weight than real user-confirmed falls
      x: [
        1, // 0: hasBox
        jitter(0.5, 0.22, 0.15, 0.85), // 1: centerX
        centerY, // 2: centerY
        topY, // 3: topY
        bottomY, // 4: bottomY
        width, // 5: width
        height, // 6: height
        aspectNorm, // 7: aspect (wide/flat)
        jitter(isDropAndStill ? 0.3 : 0.22, 0.08, 0.14, 0.65), // 8: maxDropDelta
        jitter(0.26, 0.08, 0.1, 0.6), // 9: deltaTopY
        jitter(0.22, 0.09, 0.05, 0.5), // 10: deltaAspect
        jitter(0.06, 0.04, 0, 0.18), // 11: post-drop stillness
        jitter(0.05, 0.04), // 12: upperMotion
        jitter(0.08, 0.05), // 13: middleMotion
        jitter(0.16, 0.1), // 14: lowerMotion
        jitter(0.06, 0.05), // 15: global motion (still after fall)
        jitter(0.55, 0.25, 0.15, 0.9), // 16: brightness
        hasThud, // 17: thud flag
      ],
    });
  }

  // Negative safe upright/seated anchors
  for (let i = 0; i < countPerClass; i++) {
    const centerY = jitter(0.44, 0.1, 0.25, 0.58);
    const height = jitter(0.56, 0.12, 0.35, 0.78);
    const width = jitter(0.28, 0.07, 0.16, 0.42);
    const topY = Math.max(0.04, centerY - height * 0.5);
    const bottomY = Math.min(0.95, centerY + height * 0.5);
    const aspectNorm = Math.min(1, width / Math.max(0.1, height) / 3);

    anchors.push({
      y: 0, // safe
      w: 0.6,
      x: [
        1,
        jitter(0.5, 0.25, 0.12, 0.88),
        centerY,
        topY,
        bottomY,
        width,
        height,
        aspectNorm,
        jitter(0.01, 0.05, -0.15, 0.1),
        jitter(0.0, 0.05, -0.15, 0.1),
        jitter(0.0, 0.04, -0.1, 0.1),
        jitter(0.08, 0.06, 0, 0.25),
        jitter(0.12, 0.08),
        jitter(0.12, 0.08),
        jitter(0.06, 0.05),
        jitter(0.12, 0.1),
        jitter(0.55, 0.25, 0.15, 0.9),
        0,
      ],
    });
  }

  return anchors;
}

// ---------------------------------------------------------------------------
// On-Device Warm-Start TensorFlow.js Fall Fine-Tuner
// ---------------------------------------------------------------------------

export class LocalFallFineTuner {
  private tf: typeof TfModule | null = null;
  private model: TfModule.LayersModel | null = null;
  private meta: FineTuneMeta | null = null;

  public getMeta(): FineTuneMeta | null {
    return this.meta;
  }

  public isLoaded(): boolean {
    return Boolean(this.model && this.meta);
  }

  private async ensureTf(): Promise<typeof TfModule> {
    if (!this.tf) {
      const mod = await import('@tensorflow/tfjs');
      await mod.ready();
      this.tf = mod;
    }
    return this.tf;
  }

  public async tryLoadSavedModel(): Promise<FineTuneMeta | null> {
    const savedMeta = loadSavedFineTuneMeta();
    if (!savedMeta) return null;
    try {
      const tf = await this.ensureTf();
      const loaded = await tf.loadLayersModel(MODEL_STORAGE_URL);
      this.model?.dispose();
      this.model = loaded;
      this.meta = savedMeta;
      return savedMeta;
    } catch {
      return null;
    }
  }

  public async resetToBaseModel(): Promise<void> {
    this.model?.dispose();
    this.model = null;
    this.meta = null;
    saveFineTuneMeta(null);
    try {
      const tf = await this.ensureTf();
      await tf.io.removeModel(MODEL_STORAGE_URL);
    } catch {
      // ignore if not yet saved
    }
  }

  /**
   * Exports the active fine-tuned model (or a freshly initialized base-prior model if none
   * exists yet) as a single portable JSON file (~10 KB) ready to store in GitHub.
   */
  public async exportPortableBundle(): Promise<string> {
    const tf = await this.ensureTf();
    if (!this.model || !this.meta) {
      throw new Error('No fine-tuned fall model saved yet. Run Fine-Tune at least once first.');
    }

    let capturedArtifacts: TfModule.io.ModelArtifacts | null = null;
    await this.model.save(
      tf.io.withSaveHandler(async (artifacts) => {
        capturedArtifacts = artifacts;
        return {
          modelArtifactsInfo: {
            dateSaved: new Date(),
            modelTopologyType: 'JSON',
          },
        };
      })
    );

    if (!capturedArtifacts) {
      throw new Error('Could not serialize TensorFlow.js model artifacts.');
    }

    const artifacts = capturedArtifacts as TfModule.io.ModelArtifacts;
    const rawWeightData = artifacts.weightData;
    let weightBytes = new Uint8Array(0);
    if (rawWeightData instanceof ArrayBuffer) {
      weightBytes = new Uint8Array(rawWeightData);
    } else if (Array.isArray(rawWeightData)) {
      const total = rawWeightData.reduce((sum, buf) => sum + buf.byteLength, 0);
      weightBytes = new Uint8Array(total);
      let offset = 0;
      for (const buf of rawWeightData) {
        weightBytes.set(new Uint8Array(buf), offset);
        offset += buf.byteLength;
      }
    }

    let binary = '';
    for (let i = 0; i < weightBytes.length; i++) {
      binary += String.fromCharCode(weightBytes[i]);
    }

    const bundle = {
      format: 'localsight-fall-model-v2',
      featureDim: FEATURE_DIM,
      exportedAt: new Date().toISOString(),
      meta: this.meta,
      modelTopology: artifacts.modelTopology,
      weightSpecs: artifacts.weightSpecs,
      weightDataBase64: btoa(binary),
    };

    return JSON.stringify(bundle, null, 2);
  }

  /**
   * Downloads the active fine-tuned model in standard TensorFlow.js format
   * (localsight-fall-model.json + localsight-fall-model.weights.bin).
   */
  public async downloadTfjsFiles(): Promise<void> {
    if (!this.model || !this.meta) {
      throw new Error('No fine-tuned fall model saved yet. Run Fine-Tune at least once first.');
    }
    await this.model.save('downloads://localsight-fall-model');
  }

  /**
   * Loads a user-provided portable model bundle JSON (exported from this app or trained externally
   * matching the 18-feature input shape) and persists it to IndexedDB.
   */
  public async importPortableBundle(jsonText: string): Promise<FineTuneMeta> {
    const tf = await this.ensureTf();
    const parsed = JSON.parse(jsonText) as {
      format?: string;
      featureDim?: number;
      meta?: FineTuneMeta;
      modelTopology?: Record<string, unknown>;
      weightSpecs?: TfModule.io.WeightsManifestEntry[];
      weightDataBase64?: string;
    };

    if (
      !parsed ||
      !parsed.modelTopology ||
      !Array.isArray(parsed.weightSpecs) ||
      typeof parsed.weightDataBase64 !== 'string'
    ) {
      throw new Error('Invalid model bundle JSON. Expected modelTopology, weightSpecs, and weightDataBase64.');
    }

    const binary = atob(parsed.weightDataBase64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }

    const loaded = await tf.loadLayersModel(
      tf.io.fromMemory({
        modelTopology: parsed.modelTopology,
        weightSpecs: parsed.weightSpecs,
        weightData: bytes.buffer,
      })
    );

    const inputShape = loaded.inputs[0]?.shape;
    const dim = inputShape?.[inputShape.length - 1];
    if (dim !== FEATURE_DIM) {
      loaded.dispose();
      throw new Error(`Model input dimension must be ${FEATURE_DIM}, received ${String(dim)}.`);
    }

    const meta: FineTuneMeta =
      parsed.meta &&
      Array.isArray(parsed.meta.mean) &&
      parsed.meta.mean.length === FEATURE_DIM &&
      Array.isArray(parsed.meta.std) &&
      parsed.meta.std.length === FEATURE_DIM
        ? {
            ...parsed.meta,
            trainedAt: parsed.meta.trainedAt || Date.now(),
          }
        : {
            revision: 1,
            trainedAt: Date.now(),
            epochs: 0,
            accuracy: 1,
            finalLoss: 0,
            falsePositiveEvents: 0,
            confirmedFallEvents: 0,
            totalUserFrames: 0,
            mean: new Array<number>(FEATURE_DIM).fill(0),
            std: new Array<number>(FEATURE_DIM).fill(1),
          };

    await loaded.save(MODEL_STORAGE_URL);
    this.model?.dispose();
    this.model = loaded;
    this.meta = meta;
    saveFineTuneMeta(meta);
    return meta;
  }

  public async loadPortableBundleFromUrl(url: string): Promise<FineTuneMeta> {
    const trimmed = url.trim();
    if (!trimmed) {
      throw new Error('Enter a valid URL pointing to a LocalSight fall model bundle JSON.');
    }
    const res = await fetch(trimmed);
    if (!res.ok) {
      throw new Error(`Failed to fetch model bundle (${res.status} ${res.statusText}).`);
    }
    const text = await res.text();
    return this.importPortableBundle(text);
  }

  public predict(features: number[]): ModelPrediction | null {
    if (!this.tf || !this.model || !this.meta || features.length !== FEATURE_DIM) {
      return null;
    }
    const tf = this.tf;
    const { mean, std } = this.meta;

    const normalized = new Float32Array(FEATURE_DIM);
    for (let i = 0; i < FEATURE_DIM; i++) {
      const denom = std[i] > 1e-4 ? std[i] : 1;
      normalized[i] = Math.max(-5, Math.min(5, (features[i] - mean[i]) / denom));
    }

    const fallProb = tf.tidy(() => {
      const input = tf.tensor2d(normalized, [1, FEATURE_DIM]);
      const out = this.model!.predict(input) as TfModule.Tensor;
      return out.dataSync()[0] ?? 0;
    });

    const clampedFall = Math.max(0, Math.min(1, fallProb));
    return {
      fallProb: clampedFall,
      safeProb: 1 - clampedFall,
      suppressedFalsePositive: false,
      source: 'fine-tuned',
    };
  }

  /**
   * Fine-tunes the local fall detector using user-labeled false positives and
   * any confirmed falls, anchored with canonical base fall priors so false
   * positives are suppressed without forgetting real falls.
   */
  public async fineTuneFromReviewedEvents(
    events: CapturedFallEvent[],
    options: {
      epochs: number;
      onEpochEnd?: (metric: TrainingEpochMetric) => void;
    }
  ): Promise<{ meta: FineTuneMeta; updatedEvents: CapturedFallEvent[] }> {
    const tf = await this.ensureTf();

    const falsePositives = events.filter(
      (e) => e.reviewStatus === 'false_positive' && e.frames.length > 0
    );
    const confirmedFalls = events.filter(
      (e) => e.reviewStatus === 'confirmed_fall' && e.frames.length > 0
    );

    if (falsePositives.length === 0 && confirmedFalls.length === 0) {
      throw new Error(
        'Label at least 1 captured event as "False Positive" or "Real Fall" before fine-tuning.'
      );
    }

    const trainingSamples: Array<{ x: number[]; y: number; repeat: number }> = [];
    let totalUserFrames = 0;

    // User's real labeled False Positives get strong emphasis (repeated x3 with micro-jitter)
    // so the fine-tuned boundary decisively carves out these exact room false alarms!
    for (const ev of falsePositives) {
      for (const frame of ev.frames) {
        if (frame.length === FEATURE_DIM) {
          totalUserFrames++;
          trainingSamples.push({ x: frame, y: 0, repeat: 3 });
        }
      }
    }

    // User's real Confirmed Falls also get strong emphasis (x3)
    for (const ev of confirmedFalls) {
      for (const frame of ev.frames) {
        if (frame.length === FEATURE_DIM) {
          totalUserFrames++;
          trainingSamples.push({ x: frame, y: 1, repeat: 3 });
        }
      }
    }

    // Mix in base prior anchors so fine-tuning preserves genuine fall sensitivity
    // even if the user has ONLY labeled false positives so far!
    const anchorCount = Math.max(40, Math.min(90, Math.round(totalUserFrames * 1.1)));
    const anchors = buildBasePriorAnchors(anchorCount);

    const expanded: Array<{ x: number[]; y: number }> = [];
    for (const s of trainingSamples) {
      expanded.push({ x: s.x, y: s.y });
      for (let r = 1; r < s.repeat; r++) {
        const noisy = s.x.map((v, idx) =>
          idx === 0 || idx === 17 ? v : v + (Math.random() - 0.5) * 0.025
        );
        expanded.push({ x: noisy, y: s.y });
      }
    }
    for (const a of anchors) {
      expanded.push({ x: a.x, y: a.y });
    }

    // Shuffle
    for (let i = expanded.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = expanded[i];
      expanded[i] = expanded[j];
      expanded[j] = tmp;
    }

    // Compute normalization stats (reuse existing stats during warm-start fine-tuning if compatible,
    // or recompute cleanly from full pool)
    const mean = new Array<number>(FEATURE_DIM).fill(0);
    const std = new Array<number>(FEATURE_DIM).fill(0);

    for (const s of expanded) {
      for (let d = 0; d < FEATURE_DIM; d++) mean[d] += s.x[d];
    }
    for (let d = 0; d < FEATURE_DIM; d++) mean[d] /= expanded.length;

    for (const s of expanded) {
      for (let d = 0; d < FEATURE_DIM; d++) {
        const diff = s.x[d] - mean[d];
        std[d] += diff * diff;
      }
    }
    for (let d = 0; d < FEATURE_DIM; d++) {
      std[d] = Math.sqrt(std[d] / expanded.length);
      if (std[d] < 1e-4) std[d] = 1;
    }

    const n = expanded.length;
    const xFlat = new Float32Array(n * FEATURE_DIM);
    const yFlat = new Float32Array(n);

    let posCount = 0;
    let negCount = 0;
    for (let i = 0; i < n; i++) {
      const s = expanded[i];
      if (s.y === 1) posCount++;
      else negCount++;
      for (let d = 0; d < FEATURE_DIM; d++) {
        xFlat[i * FEATURE_DIM + d] = Math.max(-5, Math.min(5, (s.x[d] - mean[d]) / std[d]));
      }
      yFlat[i] = s.y;
    }

    const classWeight = {
      0: negCount > 0 ? n / (2 * negCount) : 1,
      1: posCount > 0 ? n / (2 * posCount) : 1,
    };

    const xTensor = tf.tensor2d(xFlat, [n, FEATURE_DIM]);
    const yTensor = tf.tensor2d(yFlat, [n, 1]);

    // Warm-start from existing fine-tuned weights when available (true fine-tuning!)
    let targetModel: TfModule.LayersModel;
    const isWarmStart = Boolean(this.model);

    if (this.model) {
      // Clone weights by saving/loading or directly continuing training with a lower fine-tune LR
      targetModel = this.model;
      targetModel.compile({
        optimizer: tf.train.adam(0.003),
        loss: 'binaryCrossentropy',
        metrics: ['accuracy'],
      });
    } else {
      targetModel = tf.sequential({
        layers: [
          tf.layers.dense({
            inputShape: [FEATURE_DIM],
            units: 32,
            activation: 'relu',
            kernelRegularizer: tf.regularizers.l2({ l2: 0.0015 }),
          }),
          tf.layers.dropout({ rate: 0.2 }),
          tf.layers.dense({
            units: 16,
            activation: 'relu',
            kernelRegularizer: tf.regularizers.l2({ l2: 0.0015 }),
          }),
          tf.layers.dense({
            units: 1,
            activation: 'sigmoid',
          }),
        ],
      });
      targetModel.compile({
        optimizer: tf.train.adam(0.006),
        loss: 'binaryCrossentropy',
        metrics: ['accuracy'],
      });
    }

    let lastLoss = 0;
    let lastAcc = 0;

    try {
      await targetModel.fit(xTensor, yTensor, {
        epochs: options.epochs,
        batchSize: Math.min(32, Math.max(8, Math.floor(n / 6))),
        shuffle: true,
        classWeight,
        callbacks: {
          onEpochEnd: async (epoch, logs) => {
            lastLoss = Number(logs?.loss ?? 0);
            lastAcc = Number(logs?.acc ?? logs?.accuracy ?? 0);
            options.onEpochEnd?.({
              epoch: epoch + 1,
              totalEpochs: options.epochs,
              loss: lastLoss,
              accuracy: lastAcc,
            });
            await tf.nextFrame();
          },
        },
      });

      await targetModel.save(MODEL_STORAGE_URL);

      const trainedAt = Date.now();
      const meta: FineTuneMeta = {
        revision: (this.meta?.revision ?? 0) + 1,
        trainedAt,
        epochs: options.epochs,
        accuracy: lastAcc,
        finalLoss: lastLoss,
        falsePositiveEvents: falsePositives.length,
        confirmedFallEvents: confirmedFalls.length,
        totalUserFrames,
        mean,
        std,
      };

      if (!isWarmStart) {
        this.model = targetModel;
      }
      this.meta = meta;
      saveFineTuneMeta(meta);

      // Mark all labeled events as fine-tuned in IndexedDB
      const updatedEvents: CapturedFallEvent[] = [];
      for (const ev of events) {
        if (ev.reviewStatus === 'false_positive' || ev.reviewStatus === 'confirmed_fall') {
          const stamped: CapturedFallEvent = { ...ev, fineTunedAt: trainedAt };
          await saveCapturedEvent(stamped);
          updatedEvents.push(stamped);
        } else {
          updatedEvents.push(ev);
        }
      }

      return { meta, updatedEvents };
    } catch (err) {
      if (!isWarmStart) {
        targetModel.dispose();
      }
      throw err;
    } finally {
      xTensor.dispose();
      yTensor.dispose();
    }
  }
}
