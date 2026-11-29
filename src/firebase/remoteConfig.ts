import type { FirebaseApp } from 'firebase/app';
import { DEFAULT_ROUTING_THRESHOLDS } from '../ai/routing';
import { loadCloudModel } from '../lib/env';
import { MAX_INPUT_LENGTH } from '../redaction';

export const ALLOWED_CLOUD_MODELS: ReadonlySet<string> = new Set([
  'gemini-4-hydrogen',
  'gemini-4-argon',
  'gemini-4-carbon',
  'gemini-3.8-flash',
  'gemini-3.5-flash',
  'gemini-3.5-flash-lite',
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
]);

const REMOTE_CONFIG_TIMEOUT_MS = 3_000;

export const MIN_ON_DEVICE_CHARS = 1_000;
export const MAX_ON_DEVICE_CHARS_LIMIT = 20_000;
export const MIN_CLOUD_CHARS = 1_000;
export const MAX_CLOUD_CHARS_LIMIT = MAX_INPUT_LENGTH;
const PROMPT_VERSION_RE = /^[a-zA-Z0-9._-]{1,24}$/;

export const MIN_FIRST_TOKEN_TIMEOUT_MS = 5_000;
export const MAX_FIRST_TOKEN_TIMEOUT_MS = 60_000;
export const DEFAULT_FIRST_TOKEN_TIMEOUT_MS = 25_000;
export const MIN_STEP_TIMEOUT_MS = 10_000;
export const MAX_STEP_TIMEOUT_MS = 120_000;
export const DEFAULT_STEP_TIMEOUT_MS = 45_000;

export type ConfigSource = 'default' | 'remote';

export interface VeilRemoteConfig {
  readonly maxOnDeviceChars: number;
  readonly maxCloudChars: number;
  readonly cloudModel: string;
  readonly promptVersion: string;
  readonly cloudEnabled: boolean;
  readonly firstTokenTimeoutMs: number;
  readonly stepTimeoutMs: number;
  readonly source: ConfigSource;
}

export function getDefaultRemoteConfig(): VeilRemoteConfig {
  const envModel = loadCloudModel();
  const cloudModel = ALLOWED_CLOUD_MODELS.has(envModel) ? envModel : 'gemini-4-hydrogen';
  return {
    maxOnDeviceChars: DEFAULT_ROUTING_THRESHOLDS.maxOnDeviceChars,
    maxCloudChars: DEFAULT_ROUTING_THRESHOLDS.maxCloudChars,
    cloudModel,
    promptVersion: 'v1',
    cloudEnabled: true,
    firstTokenTimeoutMs: DEFAULT_FIRST_TOKEN_TIMEOUT_MS,
    stepTimeoutMs: DEFAULT_STEP_TIMEOUT_MS,
    source: 'default',
  };
}

function clampFiniteInt(raw: unknown, min: number, max: number, fallback: number): number {
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num)) {
    return fallback;
  }
  const rounded = Math.floor(num);
  return Math.min(max, Math.max(min, rounded));
}

function parseBooleanStrict(raw: unknown, fallback: boolean): boolean {
  if (typeof raw === 'boolean') {
    return raw;
  }
  if (typeof raw === 'string') {
    const lower = raw.trim().toLowerCase();
    if (lower === 'true') return true;
    if (lower === 'false') return false;
  }
  return fallback;
}

/**
 * Validates and clamps raw Remote Config values.
 * Invalid or malicious values fall back to safe defaults; numbers are clamped.
 */
export function sanitizeRemoteConfig(
  raw: Partial<Record<string, unknown>>,
  source: ConfigSource,
): VeilRemoteConfig {
  const defaults = getDefaultRemoteConfig();

  const maxOnDeviceChars = clampFiniteInt(
    raw.veil_max_on_device_chars,
    MIN_ON_DEVICE_CHARS,
    MAX_ON_DEVICE_CHARS_LIMIT,
    defaults.maxOnDeviceChars,
  );

  const maxCloudChars = clampFiniteInt(
    raw.veil_max_cloud_chars,
    MIN_CLOUD_CHARS,
    MAX_CLOUD_CHARS_LIMIT,
    defaults.maxCloudChars,
  );

  const rawModel = typeof raw.veil_cloud_model === 'string' ? raw.veil_cloud_model.trim() : '';
  const cloudModel = ALLOWED_CLOUD_MODELS.has(rawModel) ? rawModel : defaults.cloudModel;

  const rawPromptVer =
    typeof raw.veil_prompt_version === 'string' ? raw.veil_prompt_version.trim() : '';
  const promptVersion = PROMPT_VERSION_RE.test(rawPromptVer)
    ? rawPromptVer
    : defaults.promptVersion;

  const cloudEnabled = parseBooleanStrict(raw.veil_cloud_enabled, defaults.cloudEnabled);
  const firstTokenTimeoutMs = clampFiniteInt(
    raw.veil_first_token_timeout_ms,
    MIN_FIRST_TOKEN_TIMEOUT_MS,
    MAX_FIRST_TOKEN_TIMEOUT_MS,
    defaults.firstTokenTimeoutMs,
  );
  const stepTimeoutMs = clampFiniteInt(
    raw.veil_step_timeout_ms,
    MIN_STEP_TIMEOUT_MS,
    MAX_STEP_TIMEOUT_MS,
    defaults.stepTimeoutMs,
  );

  return {
    maxOnDeviceChars,
    maxCloudChars,
    cloudModel,
    promptVersion,
    cloudEnabled,
    firstTokenTimeoutMs,
    stepTimeoutMs,
    source,
  };
}

/**
 * Fetches and activates Firebase Remote Config, falling back cleanly to compiled
 * defaults when offline or if fetch fails.
 */
export async function loadRemoteConfig(app: FirebaseApp): Promise<VeilRemoteConfig> {
  const defaults = getDefaultRemoteConfig();

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return defaults;
  }

  try {
    const { fetchAndActivate, getRemoteConfig, getValue } = await import('firebase/remote-config');
    const rc = getRemoteConfig(app);
    rc.settings.minimumFetchIntervalMillis = import.meta.env.DEV ? 60_000 : 3_600_000;
    rc.defaultConfig = {
      veil_max_on_device_chars: defaults.maxOnDeviceChars,
      veil_max_cloud_chars: defaults.maxCloudChars,
      veil_cloud_model: defaults.cloudModel,
      veil_prompt_version: defaults.promptVersion,
      veil_cloud_enabled: defaults.cloudEnabled,
      veil_first_token_timeout_ms: defaults.firstTokenTimeoutMs,
      veil_step_timeout_ms: defaults.stepTimeoutMs,
    };

    const timeoutPromise = new Promise<boolean>((resolve) => {
      setTimeout(() => {
        resolve(false);
      }, REMOTE_CONFIG_TIMEOUT_MS);
    });
    const activated = await Promise.race([fetchAndActivate(rc), timeoutPromise]);
    const vMaxOnDevice = getValue(rc, 'veil_max_on_device_chars');
    const vMaxCloud = getValue(rc, 'veil_max_cloud_chars');
    const vModel = getValue(rc, 'veil_cloud_model');
    const vPrompt = getValue(rc, 'veil_prompt_version');
    const vCloudEnabled = getValue(rc, 'veil_cloud_enabled');
    const vFirstToken = getValue(rc, 'veil_first_token_timeout_ms');
    const vStepTimeout = getValue(rc, 'veil_step_timeout_ms');

    const hasRemote =
      activated ||
      vMaxOnDevice.getSource() === 'remote' ||
      vMaxCloud.getSource() === 'remote' ||
      vModel.getSource() === 'remote' ||
      vPrompt.getSource() === 'remote' ||
      vCloudEnabled.getSource() === 'remote' ||
      vFirstToken.getSource() === 'remote' ||
      vStepTimeout.getSource() === 'remote';

    return sanitizeRemoteConfig(
      {
        veil_max_on_device_chars: vMaxOnDevice.asString(),
        veil_max_cloud_chars: vMaxCloud.asString(),
        veil_cloud_model: vModel.asString(),
        veil_prompt_version: vPrompt.asString(),
        veil_cloud_enabled: vCloudEnabled.asString(),
        veil_first_token_timeout_ms: vFirstToken.asString(),
        veil_step_timeout_ms: vStepTimeout.asString(),
      },
      hasRemote ? 'remote' : 'default',
    );
  } catch {
    return defaults;
  }
}
