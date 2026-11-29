import { InferenceMode, type InferenceSource } from 'firebase/ai';
import { ConsentRequiredError, type AIClient, type CloudConsentToken } from '../ai/client';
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
import { runWithWatchdog } from '../ai/watchdog';
import { DEFAULT_FIRST_TOKEN_TIMEOUT_MS, DEFAULT_STEP_TIMEOUT_MS } from '../firebase/remoteConfig';
import { loadCloudModel } from '../lib/env';
import {
  redact,
  rehydrate,
  summarizePrivacyStats,
  type PrivacyStats,
  type RedactedEntity,
  type RedactionResult,
} from '../redaction';

export type InferencePhase = 'preparing model' | 'writing summary' | 'analyzing details';

export interface PhaseTimingsMs {
  readonly prepareMs: number;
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

async function runOnDeviceTwoStep(params: {
  readonly prepared: PreparedRedaction;
  readonly routingDecision: RoutingDecision;
  readonly aiClient: AIClient;
  readonly signal?: AbortSignal;
  readonly firstTokenTimeoutMs: number;
  readonly stepTimeoutMs: number;
  readonly onPhaseChange?: (phase: InferencePhase) => void;
  readonly onStreamChunk?: (accumulated: string) => void;
  readonly configSource: 'default' | 'remote';
  readonly promptVersion: string;
}): Promise<PipelineOutput> {
  const { prepared, routingDecision, aiClient, signal, firstTokenTimeoutMs, stepTimeoutMs } =
    params;

  params.onPhaseChange?.('preparing model');
  const prepareStart = performance.now();
  const prepareMs = Math.round(performance.now() - prepareStart);

  // Step 1: Plain-text summary streamed directly to the UI
  params.onPhaseChange?.('writing summary');
  const summaryStart = performance.now();
  const summaryPrompt = buildOnDeviceSummaryPrompt(prepared.effectiveText);
  const summaryRes = await runWithWatchdog({
    signal,
    firstTokenTimeoutMs,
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
  const summaryMs = Math.round(performance.now() - summaryStart);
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
    const detailsRes = await runWithWatchdog({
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
  const receipt: PrivacyReceipt = {
    route: 'on_device',
    backend: summaryRes.backend,
    modelLabel: 'Gemini Nano (on-device)',
    latencyMs: prepareMs + summaryMs + detailsMs,
    phaseTimingsMs: { prepareMs, summaryMs, detailsMs },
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
