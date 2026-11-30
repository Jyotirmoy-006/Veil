import {
  getAI,
  getGenerativeModel,
  GoogleAIBackend,
  InferenceMode,
  type InferenceSource,
  type LanguageModelCreateOptions,
} from 'firebase/ai';
import type { FirebaseApp } from 'firebase/app';
import { loadCloudModel } from '../lib/env';
import type { NanoAvailabilityState } from '../lib/types';
import { checkNanoAvailability } from './hybrid';
import { EXPLANATION_JSON_SCHEMA, FIREBASE_EXPLANATION_SCHEMA } from './schemas';
import { WatchdogError } from './watchdog';

const ON_DEVICE_LANGUAGE_OPTIONS: LanguageModelCreateOptions = {
  expectedInputs: [{ type: 'text', languages: ['en'] }],
  expectedOutputs: [{ type: 'text', languages: ['en'] }],
};

interface ChromeLanguageModelPromptOptions {
  readonly signal?: AbortSignal;
  readonly responseConstraint?: Record<string, unknown>;
}

interface ChromeLanguageModelSession {
  destroy?: () => void;
  clone?: (options?: { signal?: AbortSignal }) => Promise<ChromeLanguageModelSession>;
  promptStreaming?: (
    prompt: string,
    options?: ChromeLanguageModelPromptOptions,
  ) => AsyncIterable<string>;
  prompt?: (prompt: string, options?: ChromeLanguageModelPromptOptions) => Promise<string>;
}

interface ChromeLanguageModelFactory {
  availability?: (options?: LanguageModelCreateOptions) => Promise<string>;
  create?: (
    options?: LanguageModelCreateOptions & { signal?: AbortSignal },
  ) => Promise<ChromeLanguageModelSession>;
}

let warmedSession: ChromeLanguageModelSession | null = null;
let warmUpInFlight: Promise<void> | null = null;
let activeRunSession: ChromeLanguageModelSession | null = null;
let warmedSessionDirty = false;

export function hasWarmedOnDeviceSession(): boolean {
  return warmedSession !== null && !warmedSessionDirty;
}

/**
 * Warms up an on-device Chrome LanguageModel session in the background
 * ONLY when availability is already `'available'` (never triggers a download).
 */
export function warmUpOnDeviceSession(): void {
  if (warmedSession || warmUpInFlight) {
    return;
  }
  const lm = (globalThis as { LanguageModel?: ChromeLanguageModelFactory }).LanguageModel;
  if (!lm || typeof lm.availability !== 'function' || typeof lm.create !== 'function') {
    return;
  }
  const createFn = lm.create.bind(lm);
  warmUpInFlight = lm
    .availability(ON_DEVICE_LANGUAGE_OPTIONS)
    .then(async (state) => {
      if (state === 'available' && !warmedSession) {
        warmedSession = await createFn(ON_DEVICE_LANGUAGE_OPTIONS);
      }
    })
    .catch(() => {
      // Background warm-up failures must never surface or block the UI.
    })
    .finally(() => {
      warmUpInFlight = null;
    });
}

/**
 * Destroys any warmed on-device session (called on Clear session, abort/timeout, and page unload).
 */
export function destroyWarmSession(): void {
  warmedSessionDirty = false;
  if (warmedSession) {
    try {
      warmedSession.destroy?.();
    } catch {
      // Ignore destroy errors.
    }
    warmedSession = null;
  }
}

/**
 * Destroys both any active in-flight on-device session and the warmed base session.
 * Ensures a timed-out or aborted prompt can never leave a busy session behind.
 */
export function resetOnDeviceSession(): void {
  if (activeRunSession) {
    try {
      activeRunSession.destroy?.();
    } catch {
      // Ignore destroy errors.
    }
    activeRunSession = null;
  }
  destroyWarmSession();
}

const CONSENT_BRAND = Symbol('CloudConsentToken');

/**
 * Opaque capability token proving the user explicitly approved sending
 * the redacted text to the cloud in the consent gate modal.
 */
export interface CloudConsentToken {
  readonly [CONSENT_BRAND]: true;
  readonly grantedAt: number;
}

/**
 * Creates a cloud consent token. Should ONLY be invoked from the Consent Gate UI
 * when the user clicks "Send redacted text".
 */
export function grantCloudConsent(): CloudConsentToken {
  return {
    [CONSENT_BRAND]: true,
    grantedAt: Date.now(),
  };
}

export function isValidConsentToken(token: unknown): token is CloudConsentToken {
  return typeof token === 'object' && token !== null && CONSENT_BRAND in token;
}

export class ConsentRequiredError extends Error {
  constructor(message = 'Cloud inference is blocked without an explicit user consent token.') {
    super(message);
    this.name = 'ConsentRequiredError';
  }
}

export interface AIGenerateRequest {
  readonly prompt: string;
  readonly mode: typeof InferenceMode.ONLY_ON_DEVICE | typeof InferenceMode.ONLY_IN_CLOUD;
  readonly consentToken?: CloudConsentToken;
  readonly signal?: AbortSignal;
  /** Pass `null` for plain-text on-device output; omit for default JSON schema. */
  readonly onDeviceSchema?: Record<string, unknown> | null;
  readonly onChunk?: (accumulatedText: string) => void;
}

export interface AIGenerateTimings {
  readonly sessionCreateMs: number;
  readonly firstTokenMs: number | null;
  readonly generationMs: number;
}

export interface AIGenerateResponse {
  readonly text: string;
  readonly backend: InferenceSource | 'unknown';
  readonly latencyMs: number;
  readonly timings?: AIGenerateTimings;
}

export interface AIClient {
  checkAvailability(): Promise<NanoAvailabilityState>;
  initializeOnDevice(onProgress?: (progress: number) => void): Promise<void>;
  generate(request: AIGenerateRequest): Promise<AIGenerateResponse>;
  resetOnDeviceSession?(): void;
}

/**
 * Production Firebase AI Logic client implementing `AIClient` with streaming,
 * structured output schemas, AbortSignal support, and consent-token enforcement.
 */
export class FirebaseAIClient implements AIClient {
  private readonly app: FirebaseApp;
  private readonly cloudModel: string;

  constructor(app: FirebaseApp, cloudModel: string = loadCloudModel()) {
    this.app = app;
    this.cloudModel = cloudModel;
  }

  checkAvailability(): Promise<NanoAvailabilityState> {
    return checkNanoAvailability();
  }

  async initializeOnDevice(onProgress?: (progress: number) => void): Promise<void> {
    const ai = getAI(this.app, { backend: new GoogleAIBackend() });
    const model = getGenerativeModel(ai, {
      mode: InferenceMode.ONLY_ON_DEVICE,
      onDeviceParams: {
        createOptions: ON_DEVICE_LANGUAGE_OPTIONS,
      },
      inCloudParams: { model: this.cloudModel },
    });
    await model.initializeDeviceModel(onProgress);
  }

  resetOnDeviceSession(): void {
    resetOnDeviceSession();
  }

  async generate(request: AIGenerateRequest): Promise<AIGenerateResponse> {
    if (
      request.mode === InferenceMode.ONLY_IN_CLOUD &&
      !isValidConsentToken(request.consentToken)
    ) {
      throw new ConsentRequiredError();
    }

    if (request.signal?.aborted) {
      throw new WatchdogError('CANCELLED', 'Run was cancelled.');
    }

    if (request.mode === InferenceMode.ONLY_ON_DEVICE) {
      const lm = (globalThis as { LanguageModel?: ChromeLanguageModelFactory }).LanguageModel;
      if (lm && typeof lm.create === 'function') {
        return await this.generateWithManagedChromeSession(lm, request);
      }
    }

    const ai = getAI(this.app, { backend: new GoogleAIBackend() });
    const promptOptions =
      request.onDeviceSchema === null
        ? undefined
        : { responseConstraint: request.onDeviceSchema ?? EXPLANATION_JSON_SCHEMA };

    const model = getGenerativeModel(ai, {
      mode: request.mode,
      onDeviceParams: {
        createOptions: ON_DEVICE_LANGUAGE_OPTIONS,
        ...(promptOptions ? { promptOptions } : {}),
      },
      inCloudParams: {
        model: this.cloudModel,
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema: FIREBASE_EXPLANATION_SCHEMA,
        },
      },
    });

    const start = performance.now();
    let firstTokenMs: number | null = null;
    try {
      const streamResult = await model.generateContentStream(
        request.prompt,
        request.signal ? { signal: request.signal } : undefined,
      );

      let accumulated = '';
      for await (const chunk of streamResult.stream) {
        if (request.signal?.aborted) {
          throw new WatchdogError('CANCELLED', 'Run was cancelled.');
        }
        const piece = chunk.text();
        if (piece) {
          if (firstTokenMs === null) {
            firstTokenMs = Math.round(performance.now() - start);
          }
          accumulated += piece;
          request.onChunk?.(accumulated);
        }
      }

      const finalResponse = await streamResult.response;
      const latencyMs = Math.round(performance.now() - start);

      return {
        text: finalResponse.text() || accumulated,
        backend: finalResponse.inferenceSource ?? 'unknown',
        latencyMs,
        timings: { sessionCreateMs: 0, firstTokenMs, generationMs: latencyMs },
      };
    } catch (err) {
      if (request.mode === InferenceMode.ONLY_ON_DEVICE) {
        resetOnDeviceSession();
      }
      if (err instanceof WatchdogError) {
        throw err;
      }
      if (request.signal?.aborted || (err instanceof Error && err.name === 'AbortError')) {
        throw new WatchdogError('CANCELLED', 'Run was cancelled.');
      }
      throw toSafeInferenceError(err, this.cloudModel);
    }
  }

  private async generateWithManagedChromeSession(
    lm: ChromeLanguageModelFactory,
    request: AIGenerateRequest,
  ): Promise<AIGenerateResponse> {
    if (warmedSessionDirty) {
      destroyWarmSession();
    }

    const totalStart = performance.now();
    const sessionCreateStart = performance.now();
    let session: ChromeLanguageModelSession | null = null;
    const abortHandler = (): void => {
      warmedSessionDirty = true;
      if (session) {
        try {
          session.destroy?.();
        } catch {
          // Ignore destroy errors on abort.
        }
        if (activeRunSession === session) {
          activeRunSession = null;
        }
      }
    };
    request.signal?.addEventListener('abort', abortHandler, { once: true });

    try {
      if (typeof lm.create !== 'function') {
        throw new Error('On-device LanguageModel factory is unavailable.');
      }
      if (warmedSession && typeof warmedSession.clone === 'function') {
        try {
          session = await warmedSession.clone(
            request.signal ? { signal: request.signal } : undefined,
          );
        } catch {
          // If cloning the warmed session fails, destroy it and create a fresh one.
          destroyWarmSession();
          session = await lm.create({
            ...ON_DEVICE_LANGUAGE_OPTIONS,
            ...(request.signal ? { signal: request.signal } : {}),
          });
        }
      } else {
        destroyWarmSession();
        session = await lm.create({
          ...ON_DEVICE_LANGUAGE_OPTIONS,
          ...(request.signal ? { signal: request.signal } : {}),
        });
      }

      activeRunSession = session;
      const sessionCreateMs = Math.round(performance.now() - sessionCreateStart);

      if (request.signal?.aborted) {
        throw new WatchdogError('CANCELLED', 'Run was cancelled.');
      }

      const genStart = performance.now();
      let firstTokenMs: number | null = null;
      let accumulated = '';

      const promptOptions: ChromeLanguageModelPromptOptions = {
        ...(request.signal ? { signal: request.signal } : {}),
        ...(request.onDeviceSchema === null
          ? {}
          : { responseConstraint: request.onDeviceSchema ?? EXPLANATION_JSON_SCHEMA }),
      };

      if (typeof session.promptStreaming === 'function') {
        const stream = session.promptStreaming(request.prompt, promptOptions);
        for await (const piece of stream) {
          if (request.signal?.aborted) {
            throw new WatchdogError('CANCELLED', 'Run was cancelled.');
          }
          if (piece) {
            if (firstTokenMs === null) {
              firstTokenMs = Math.round(performance.now() - genStart);
            }
            accumulated += piece;
            request.onChunk?.(accumulated);
          }
        }
      } else if (typeof session.prompt === 'function') {
        const full = await session.prompt(request.prompt, promptOptions);
        if (request.signal?.aborted) {
          throw new WatchdogError('CANCELLED', 'Run was cancelled.');
        }
        firstTokenMs = Math.round(performance.now() - genStart);
        accumulated = full;
        if (full) {
          request.onChunk?.(full);
        }
      } else {
        throw new Error('On-device LanguageModel session does not support prompt execution.');
      }

      const generationMs = Math.round(performance.now() - genStart);
      const latencyMs = Math.round(performance.now() - totalStart);

      return {
        text: accumulated,
        backend: 'on_device',
        latencyMs,
        timings: { sessionCreateMs, firstTokenMs, generationMs },
      };
    } catch (err) {
      warmedSessionDirty = true;
      destroyWarmSession();
      if (err instanceof WatchdogError) {
        throw err;
      }
      if (request.signal?.aborted || (err instanceof Error && err.name === 'AbortError')) {
        throw new WatchdogError('CANCELLED', 'Run was cancelled.');
      }
      throw toSafeInferenceError(err, this.cloudModel);
    } finally {
      request.signal?.removeEventListener('abort', abortHandler);
      if (session) {
        try {
          session.destroy?.();
        } catch {
          // Ignore destroy errors.
        }
        if (activeRunSession === session) {
          activeRunSession = null;
        }
      }
    }
  }
}

/**
 * Maps raw SDK/network errors to clear user-facing errors without ever
 * echoing prompt or redacted payload text.
 */
export function toSafeInferenceError(err: unknown, cloudModel: string): Error {
  const msg = err instanceof Error ? err.message : '';
  if (/not.?found|404|unsupported.*model|invalid.*model/i.test(msg)) {
    return new Error(
      `Configured cloud model "${cloudModel}" was not found or is unavailable for this Firebase project.`,
    );
  }
  if (/app.?check|403|401|permission/i.test(msg)) {
    return new Error('Firebase App Check or API authorization failed. Check your project setup.');
  }
  return new Error('AI inference failed. Please verify connectivity and model availability.');
}
