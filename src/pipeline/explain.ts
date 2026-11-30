import { InferenceMode, type InferenceSource } from 'firebase/ai';
import {
  ConsentRequiredError,
  hasWarmedOnDeviceSession,
  type AIClient,
  type CloudConsentToken,
} from '../ai/client';
import {
  buildExplanationPrompt,
  buildOnDeviceDetailsPrompt,
  buildOnDeviceDetailsRepairPrompt,
  buildOnDeviceSummaryPrompt,
  buildRepairPrompt,
} from '../ai/prompts';
import type { RoutingDecision } from '../ai/routing';
import {
  createDegradedExplanation,
  ON_DEVICE_DETAILS_JSON_SCHEMA,
  parseAndValidateExplanation,
  parseAndValidateOnDeviceDetails,
  type ExplanationOutput,
} from '../ai/schemas';
import { runWithWatchdog, WatchdogError } from '../ai/watchdog';
import {
  DEFAULT_FIRST_TOKEN_TIMEOUT_MS,
  DEFAULT_STEP_TIMEOUT_MS,
  MAX_FIRST_TOKEN_TIMEOUT_MS,
} from '../firebase/remoteConfig';
import { loadCloudModel } from '../lib/env';
import {
  redact,
  rehydrate,
  summarizePrivacyStats,
  type PrivacyStats,
  type RedactedEntity,
  type RedactionResult,
} from '../redaction';

export type InferencePhase =
  'preparing model' | 'Restarting on-device model…' | 'writing summary' | 'analyzing details';

export interface PhaseTimingsMs {
  readonly prepareMs: number;
  readonly sessionCreateMs?: number;
  readonly firstTokenMs?: number | null;
  readonly generationMs?: number;
  readonly summaryMs: number;
  readonly detailsMs: number;
}

export interface PreparedRedaction {
  readonly baseResult: RedactionResult;
  readonly effectiveText: string;
  readonly effectiveEntities: readonly RedactedEntity[];
  readonly effectiveVault: ReadonlyMap<string, string>;
  readonly stats: PrivacyStats;
}

export interface PrivacyReceipt {
  readonly route: 'on_device' | 'cloud';
  readonly backend: InferenceSource | 'unknown';
  readonly modelLabel: string;
  readonly latencyMs: number;
  readonly phaseTimingsMs?: PhaseTimingsMs;
  readonly bytesSent: number;
  readonly redactedPayloadSent: string | null;
  readonly entities: readonly RedactedEntity[];
  readonly stats: PrivacyStats;
  readonly routingDecision: RoutingDecision;
  readonly configSource: 'default' | 'remote';
  readonly promptVersion: string;
  readonly repaired: boolean;
  readonly degraded: boolean;
  readonly detailsUnavailable?: boolean;
  readonly status?: 'success' | 'failed';
}

export function buildFailureReceipt(params: {
  readonly prepared: PreparedRedaction;
  readonly routingDecision: RoutingDecision;
  readonly configSource: 'default' | 'remote';
  readonly promptVersion: string;
  readonly latencyMs: number;
  readonly phaseTimingsMs?: PhaseTimingsMs;
  readonly cloudModelName?: string;
}): PrivacyReceipt {
  const isCloud = params.routingDecision.route === 'cloud';
  return {
    route: isCloud ? 'cloud' : 'on_device',
    backend: 'unknown',
    modelLabel: isCloud ? (params.cloudModelName ?? loadCloudModel()) : 'Gemini Nano (on-device)',
    latencyMs: params.latencyMs,
    ...(params.phaseTimingsMs ? { phaseTimingsMs: params.phaseTimingsMs } : {}),
    bytesSent: 0,
    redactedPayloadSent: null,
    entities: params.prepared.effectiveEntities,
    stats: params.prepared.stats,
    routingDecision: params.routingDecision,
    configSource: params.configSource,
    promptVersion: params.promptVersion,
    repaired: false,
    degraded: false,
    status: 'failed',
  };
}

export interface PipelineOutput {
  readonly explanation: ExplanationOutput;
  readonly receipt: PrivacyReceipt;
}

/**
 * Step 1-2: Redact locally and apply any user-specified un-redact overrides
 * (for false positives) before routing or sending anywhere.
 */
export function prepareRedaction(
  rawText: string,
  unredactedPlaceholders: ReadonlySet<string> = new Set(),
): PreparedRedaction {
  const baseResult = redact(rawText);

  if (unredactedPlaceholders.size === 0) {
    return {
      baseResult,
      effectiveText: baseResult.redactedText,
      effectiveEntities: baseResult.entities,
      effectiveVault: baseResult.vault,
      stats: summarizePrivacyStats(baseResult.entities),
    };
  }

  const restoreMap = new Map<string, string>();
  const effectiveVault = new Map<string, string>();
  for (const [placeholder, original] of baseResult.vault.entries()) {
    if (unredactedPlaceholders.has(placeholder)) {
      restoreMap.set(placeholder, original);
    } else {
      effectiveVault.set(placeholder, original);
    }
  }

  const effectiveText = rehydrate(baseResult.redactedText, restoreMap);
  const effectiveEntities = baseResult.entities.filter(
    (e) => !unredactedPlaceholders.has(e.placeholder),
  );

  return {
    baseResult,
    effectiveText,
    effectiveEntities,
    effectiveVault,
    stats: summarizePrivacyStats(effectiveEntities),
  };
}

const DEFAULT_EXPLANATION_LIMITATION =
  'This explanation is general information only and is not medical, legal, or financial advice.';

const COLD_START_FIRST_TOKEN_MS = 45_000;

async function runOnDeviceTwoStep(params: {
  readonly prepared: PreparedRedaction;
  readonly routingDecision: RoutingDecision;
  readonly aiClient: AIClient;
  readonly signal?: AbortSignal;
  readonly firstTokenTimeoutMs: number;
  readonly stepTimeoutMs: number;
  readonly onPhaseChange?: (phase: InferencePhase) => void;
  readonly onStreamChunk?: (accumulated: string) => void;
  readonly onTimings?: (timings: PhaseTimingsMs) => void;
  readonly configSource: 'default' | 'remote';
  readonly promptVersion: string;
}): Promise<PipelineOutput> {
  const { prepared, routingDecision, aiClient, signal, firstTokenTimeoutMs, stepTimeoutMs } =
    params;

  params.onPhaseChange?.('preparing model');
  const prepareStart = performance.now();
  const coldFirstTokenTimeoutMs = hasWarmedOnDeviceSession()
    ? firstTokenTimeoutMs
    : Math.min(
        MAX_FIRST_TOKEN_TIMEOUT_MS,
        Math.max(firstTokenTimeoutMs, COLD_START_FIRST_TOKEN_MS),
      );
  const prepareMs = Math.round(performance.now() - prepareStart);

  let sessionCreateMs = 0;
  let firstTokenMs: number | null = null;
  let generationMs = 0;
  const emitTimings = (summaryMs = 0, detailsMs = 0): PhaseTimingsMs => {
    const t: PhaseTimingsMs = {
      prepareMs,
      sessionCreateMs,
      firstTokenMs,
      generationMs,
      summaryMs,
      detailsMs,
    };
    params.onTimings?.(t);
    return t;
  };
  emitTimings();

  // Step 1: Plain-text summary streamed directly to the UI (with 1x silent recovery on NO_FIRST_TOKEN)
  params.onPhaseChange?.('writing summary');
  const summaryStart = performance.now();
  const summaryPrompt = buildOnDeviceSummaryPrompt(prepared.effectiveText);
  const runSummaryAttempt = (timeoutMs: number) =>
    runWithWatchdog({
      signal,
      firstTokenTimeoutMs: timeoutMs,
      stepTimeoutMs,
      execute: ({ signal: stepSignal, notifyFirstToken }) =>
        aiClient.generate({
          prompt: summaryPrompt,
          mode: InferenceMode.ONLY_ON_DEVICE,
          signal: stepSignal,
          onDeviceSchema: null,
          onChunk: (acc) => {
            notifyFirstToken();
            params.onStreamChunk?.(acc);
          },
        }),
    });

  let summaryRes;
  try {
    summaryRes = await runSummaryAttempt(coldFirstTokenTimeoutMs);
  } catch (err) {
    if (err instanceof WatchdogError && err.kind === 'NO_FIRST_TOKEN' && !signal?.aborted) {
      aiClient.resetOnDeviceSession?.();
      params.onPhaseChange?.('Restarting on-device model…');
      try {
        summaryRes = await runSummaryAttempt(
          Math.min(
            MAX_FIRST_TOKEN_TIMEOUT_MS,
            Math.max(firstTokenTimeoutMs, COLD_START_FIRST_TOKEN_MS),
          ),
        );
      } catch (retryErr) {
        emitTimings(Math.round(performance.now() - summaryStart), 0);
        throw retryErr;
      }
    } else {
      emitTimings(Math.round(performance.now() - summaryStart), 0);
      throw err;
    }
  }

  if (summaryRes.timings) {
    sessionCreateMs += summaryRes.timings.sessionCreateMs;
    firstTokenMs = summaryRes.timings.firstTokenMs;
    generationMs += summaryRes.timings.generationMs;
  }
  const summaryMs = Math.round(performance.now() - summaryStart);
  emitTimings(summaryMs, 0);
  const plainSummary = summaryRes.text.trim();

  // Step 2: Compact structured details (summary excluded). If this fails/times out,
  // keep the Step 1 summary visible and offer cloud fallback on redacted text.
  params.onPhaseChange?.('analyzing details');
  const detailsStart = performance.now();
  let repaired = false;
  let detailsUnavailable = false;
  let explanation: ExplanationOutput = {
    documentType: 'Summary (Details Unavailable)',
    plainSummary,
    keyPoints: [],
    redFlags: [],
    glossary: [],
    questionsToAsk: [],
    limitations: [DEFAULT_EXPLANATION_LIMITATION],
  };

  try {
    const detailsPrompt = buildOnDeviceDetailsPrompt(prepared.effectiveText);
    const runDetailsAttempt = () =>
      runWithWatchdog({
        signal,
        firstTokenTimeoutMs,
        stepTimeoutMs,
        execute: ({ signal: stepSignal, notifyFirstToken }) =>
          aiClient.generate({
            prompt: detailsPrompt,
            mode: InferenceMode.ONLY_ON_DEVICE,
            signal: stepSignal,
            onDeviceSchema: ON_DEVICE_DETAILS_JSON_SCHEMA,
            onChunk: () => {
              notifyFirstToken();
            },
          }),
      });

    let detailsRes;
    try {
      detailsRes = await runDetailsAttempt();
    } catch (err) {
      if (err instanceof WatchdogError && err.kind === 'NO_FIRST_TOKEN' && !signal?.aborted) {
        aiClient.resetOnDeviceSession?.();
        params.onPhaseChange?.('Restarting on-device model…');
        detailsRes = await runDetailsAttempt();
      } else {
        throw err;
      }
    }

    if (detailsRes.timings) {
      sessionCreateMs += detailsRes.timings.sessionCreateMs;
      generationMs += detailsRes.timings.generationMs;
    }

    const firstVal = parseAndValidateOnDeviceDetails(detailsRes.text);
    if (firstVal.ok) {
      explanation = { ...firstVal.data, plainSummary };
    } else {
      repaired = true;
      const repairPrompt = buildOnDeviceDetailsRepairPrompt(detailsRes.text, firstVal.error);
      const repairRes = await runWithWatchdog({
        signal,
        firstTokenTimeoutMs,
        stepTimeoutMs,
        execute: ({ signal: stepSignal, notifyFirstToken }) =>
          aiClient.generate({
            prompt: repairPrompt,
            mode: InferenceMode.ONLY_ON_DEVICE,
            signal: stepSignal,
            onDeviceSchema: ON_DEVICE_DETAILS_JSON_SCHEMA,
            onChunk: () => {
              notifyFirstToken();
            },
          }),
      });
      if (repairRes.timings) {
        sessionCreateMs += repairRes.timings.sessionCreateMs;
        generationMs += repairRes.timings.generationMs;
      }
      const secondVal = parseAndValidateOnDeviceDetails(repairRes.text);
      if (secondVal.ok) {
        explanation = { ...secondVal.data, plainSummary };
      } else {
        detailsUnavailable = true;
      }
    }
  } catch (err) {
    if (signal?.aborted) {
      throw err;
    }
    detailsUnavailable = true;
  }

  const detailsMs = Math.round(performance.now() - detailsStart);
  const phaseTimingsMs = emitTimings(summaryMs, detailsMs);
  const receipt: PrivacyReceipt = {
    route: 'on_device',
    backend: summaryRes.backend,
    modelLabel: 'Gemini Nano (on-device)',
    latencyMs: prepareMs + summaryMs + detailsMs,
    phaseTimingsMs,
    bytesSent: 0,
    redactedPayloadSent: null,
    entities: prepared.effectiveEntities,
    stats: prepared.stats,
    routingDecision,
    configSource: params.configSource,
    promptVersion: params.promptVersion,
    repaired,
    degraded: false,
    detailsUnavailable,
    status: 'success',
  };

  return { explanation, receipt };
}

/**
 * Steps 3-6: Route -> Generate (two-step on-device or cloud) -> Validate (+ 1x repair) -> Build Privacy Receipt.
 * Hard-enforces ConsentRequiredError on cloud route.
 */
export async function runExplanationPipeline(params: {
  readonly prepared: PreparedRedaction;
  readonly routingDecision: RoutingDecision;
  readonly aiClient: AIClient;
  readonly consentToken?: CloudConsentToken;
  readonly signal?: AbortSignal;
  readonly firstTokenTimeoutMs?: number;
  readonly stepTimeoutMs?: number;
  readonly onPhaseChange?: (phase: InferencePhase) => void;
  readonly onStreamChunk?: (accumulated: string) => void;
  readonly onTimings?: (timings: PhaseTimingsMs) => void;
  readonly cloudModelName?: string;
  readonly configSource?: 'default' | 'remote';
  readonly promptVersion?: string;
}): Promise<PipelineOutput> {
  const { prepared, routingDecision, aiClient, consentToken, signal, onStreamChunk } = params;
  const firstTokenTimeoutMs = params.firstTokenTimeoutMs ?? DEFAULT_FIRST_TOKEN_TIMEOUT_MS;
  const stepTimeoutMs = params.stepTimeoutMs ?? DEFAULT_STEP_TIMEOUT_MS;
  const configSource = params.configSource ?? 'default';
  const promptVersion = params.promptVersion ?? 'v1';

  if (routingDecision.route === 'blocked') {
    throw new Error(routingDecision.reasons.join(' '));
  }

  if (routingDecision.route === 'cloud' && !consentToken) {
    throw new ConsentRequiredError();
  }

  if (routingDecision.route === 'on_device') {
    return await runOnDeviceTwoStep({
      prepared,
      routingDecision,
      aiClient,
      signal,
      firstTokenTimeoutMs,
      stepTimeoutMs,
      onPhaseChange: params.onPhaseChange,
      onStreamChunk,
      onTimings: params.onTimings,
      configSource,
      promptVersion,
    });
  }

  // Cloud flow (unchanged structured JSON + 1x repair + watchdog)
  params.onPhaseChange?.('analyzing details');
  const prompt = buildExplanationPrompt(prepared.effectiveText);
  const firstRes = await runWithWatchdog({
    signal,
    firstTokenTimeoutMs,
    stepTimeoutMs,
    execute: ({ signal: stepSignal, notifyFirstToken }) =>
      aiClient.generate({
        prompt,
        mode: InferenceMode.ONLY_IN_CLOUD,
        consentToken,
        signal: stepSignal,
        onChunk: (acc) => {
          notifyFirstToken();
          onStreamChunk?.(acc);
        },
      }),
  });

  let totalLatencyMs = firstRes.latencyMs;
  let finalBackend = firstRes.backend;
  let repaired = false;
  let degraded = false;
  let explanation: ExplanationOutput;

  const firstValidation = parseAndValidateExplanation(firstRes.text);
  if (firstValidation.ok) {
    explanation = firstValidation.data;
  } else {
    repaired = true;
    const repairPrompt = buildRepairPrompt(firstRes.text, firstValidation.error);
    const repairRes = await runWithWatchdog({
      signal,
      firstTokenTimeoutMs,
      stepTimeoutMs,
      execute: ({ signal: stepSignal, notifyFirstToken }) =>
        aiClient.generate({
          prompt: repairPrompt,
          mode: InferenceMode.ONLY_IN_CLOUD,
          consentToken,
          signal: stepSignal,
          onChunk: () => {
            notifyFirstToken();
          },
        }),
    });
    totalLatencyMs += repairRes.latencyMs;
    finalBackend = repairRes.backend;

    const secondValidation = parseAndValidateExplanation(repairRes.text);
    if (secondValidation.ok) {
      explanation = secondValidation.data;
    } else {
      degraded = true;
      explanation = createDegradedExplanation(firstRes.text);
    }
  }

  const bytesSent = new TextEncoder().encode(prepared.effectiveText).byteLength;
  const cloudLabel = params.cloudModelName ?? loadCloudModel();
  const receipt: PrivacyReceipt = {
    route: 'cloud',
    backend: finalBackend,
    modelLabel: cloudLabel,
    latencyMs: totalLatencyMs,
    bytesSent,
    redactedPayloadSent: prepared.effectiveText,
    entities: prepared.effectiveEntities,
    stats: prepared.stats,
    routingDecision,
    configSource,
    promptVersion,
    repaired,
    degraded,
  };

  return { explanation, receipt };
}

/**
 * Formats a Privacy Receipt as plain text for copying.
 * Guaranteed to contain zero raw PII (uses only counts, types, and routing metadata).
 */
export function formatReceiptForCopy(receipt: PrivacyReceipt): string {
  const entityLines =
    receipt.entities.length === 0
      ? ['  - None detected']
      : receipt.entities.map((e) => `  - ${e.type} (${e.placeholder}): ${String(e.count)}x`);

  return [
    '=== Veil Privacy Receipt ===',
    `Route: ${receipt.route === 'on_device' ? 'On-Device (Local)' : 'Cloud (Redacted Only)'}`,
    `Backend Answered: ${receipt.backend}`,
    `Model: ${receipt.modelLabel}`,
    `Config Source: ${receipt.configSource} (prompt ${receipt.promptVersion})`,
    `Latency: ${String(receipt.latencyMs)} ms`,
    `Raw PII Left Device: 0 bytes`,
    `Redacted Text Sent to Cloud: ${String(receipt.bytesSent)} bytes`,
    `Routing Reasons:`,
    ...receipt.routingDecision.reasons.map((r) => `  - ${r}`),
    `Redacted Entities (${String(receipt.stats.uniqueEntities)} unique, ${String(receipt.stats.totalOccurrences)} total):`,
    ...entityLines,
  ].join('\n');
}
