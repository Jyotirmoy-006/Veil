import {
  getAI,
  getGenerativeModel,
  GoogleAIBackend,
  InferenceMode,
  type LanguageModelCreateOptions,
} from 'firebase/ai';
import type { FirebaseApp } from 'firebase/app';
import { loadCloudModel } from '../lib/env';
import type { HybridRunResult, NanoAvailabilityState, SupportedInferenceMode } from '../lib/types';

type ChromeAvailability = 'available' | 'downloadable' | 'downloading' | 'unavailable';

interface ChromeLanguageModelGlobal {
  availability?: (options?: LanguageModelCreateOptions) => Promise<ChromeAvailability>;
}

const ON_DEVICE_LANGUAGE_OPTIONS: LanguageModelCreateOptions = {
  expectedInputs: [{ type: 'text', languages: ['en'] }],
  expectedOutputs: [{ type: 'text', languages: ['en'] }],
};

/**
 * Checks Chrome's built-in Prompt API (LanguageModel) availability
 * and normalizes it into Veil's three UI states.
 */
export async function checkNanoAvailability(): Promise<NanoAvailabilityState> {
  const lm = (globalThis as { LanguageModel?: ChromeLanguageModelGlobal }).LanguageModel;
  if (!lm || typeof lm.availability !== 'function') {
    return 'unavailable';
  }

  try {
    const state = await lm.availability(ON_DEVICE_LANGUAGE_OPTIONS);
    switch (state) {
      case 'available':
        return 'available';
      case 'downloadable':
      case 'downloading':
        return 'downloading';
      case 'unavailable':
      default:
        return 'unavailable';
    }
  } catch {
    return 'unavailable';
  }
}

/**
 * Parses a UI mode string into a Firebase AI Logic InferenceMode.
 */
export function parseInferenceMode(value: string): SupportedInferenceMode {
  switch (value) {
    case 'ONLY_ON_DEVICE':
      return InferenceMode.ONLY_ON_DEVICE;
    case 'ONLY_IN_CLOUD':
      return InferenceMode.ONLY_IN_CLOUD;
    case 'PREFER_ON_DEVICE':
    default:
      return InferenceMode.PREFER_ON_DEVICE;
  }
}

/**
 * Runs hybrid inference using Firebase AI Logic SDK for Web.
 * Must be invoked from a user gesture when on-device initialization is needed.
 */
export async function runHybridInference(
  app: FirebaseApp,
  prompt: string,
  mode: SupportedInferenceMode,
  onDownloadProgress?: (progress: number) => void,
  cloudModel: string = loadCloudModel(),
): Promise<HybridRunResult> {
  const trimmed = prompt.trim();
  if (trimmed.length === 0) {
    throw new Error('Please enter a prompt before running inference.');
  }

  const ai = getAI(app, { backend: new GoogleAIBackend() });
  const model = getGenerativeModel(ai, {
    mode,
    onDeviceParams: {
      createOptions: ON_DEVICE_LANGUAGE_OPTIONS,
    },
    inCloudParams: {
      model: cloudModel,
    },
  });

  if (mode !== InferenceMode.ONLY_IN_CLOUD) {
    try {
      await model.initializeDeviceModel(onDownloadProgress);
    } catch (err) {
      // In ONLY_ON_DEVICE mode, rethrow so the caller surfaces the failure;
      // in PREFER_ON_DEVICE mode, allow generateContent to fall back to cloud.
      if (mode === InferenceMode.ONLY_ON_DEVICE) {
        throw err;
      }
    }
  }

  const start = performance.now();
  const result = await model.generateContent(trimmed);
  const latencyMs = Math.round(performance.now() - start);

  const availability = await checkNanoAvailability();
  const backend = result.response.inferenceSource ?? 'unknown';

  return {
    text: result.response.text(),
    backend,
    latencyMs,
    availability,
  };
}
