import { Schema } from 'firebase/ai';

export type RedFlagSeverity = 'low' | 'medium' | 'high';

export interface RedFlag {
  readonly severity: RedFlagSeverity;
  readonly text: string;
  readonly why: string;
}

export interface GlossaryItem {
  readonly term: string;
  readonly meaning: string;
}

export interface ExplanationOutput {
  readonly documentType: string;
  readonly plainSummary: string;
  readonly keyPoints: readonly string[];
  readonly redFlags: readonly RedFlag[];
  readonly glossary: readonly GlossaryItem[];
  readonly questionsToAsk: readonly string[];
  readonly limitations: readonly string[];
}

export type ValidationResult =
  | { readonly ok: true; readonly data: ExplanationOutput }
  | { readonly ok: false; readonly error: string };

/**
 * Standard JSON Schema object passed to Chrome Prompt API `responseConstraint`
 * when supported by the on-device adapter.
 */
export const EXPLANATION_JSON_SCHEMA: Record<string, unknown> = {
  type: 'object',
  additionalProperties: false,
  required: [
    'documentType',
    'plainSummary',
    'keyPoints',
    'redFlags',
    'glossary',
    'questionsToAsk',
    'limitations',
  ],
  properties: {
    documentType: { type: 'string' },
    plainSummary: { type: 'string' },
    keyPoints: { type: 'array', items: { type: 'string' } },
    redFlags: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['severity', 'text', 'why'],
        properties: {
          severity: { type: 'string', enum: ['low', 'medium', 'high'] },
          text: { type: 'string' },
          why: { type: 'string' },
        },
      },
    },
    glossary: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['term', 'meaning'],
        properties: {
          term: { type: 'string' },
          meaning: { type: 'string' },
        },
      },
    },
    questionsToAsk: { type: 'array', items: { type: 'string' } },
    limitations: { type: 'array', items: { type: 'string' } },
  },
};

/**
 * Firebase AI `Schema` object for in-cloud `generationConfig.responseSchema`.
 */
export const FIREBASE_EXPLANATION_SCHEMA = Schema.object({
  properties: {
    documentType: Schema.string(),
    plainSummary: Schema.string(),
    keyPoints: Schema.array({ items: Schema.string() }),
    redFlags: Schema.array({
      items: Schema.object({
        properties: {
          severity: Schema.enumString({ enum: ['low', 'medium', 'high'] }),
          text: Schema.string(),
          why: Schema.string(),
        },
      }),
    }),
    glossary: Schema.array({
      items: Schema.object({
        properties: {
          term: Schema.string(),
          meaning: Schema.string(),
        },
      }),
    }),
    questionsToAsk: Schema.array({ items: Schema.string() }),
    limitations: Schema.array({ items: Schema.string() }),
  },
});

function stripCodeFences(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('```') || !trimmed.endsWith('```')) {
    return trimmed;
  }
  const firstNewline = trimmed.indexOf('\n');
  if (firstNewline === -1) {
    return trimmed;
  }
  return trimmed.slice(firstNewline + 1, -3).trim();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function isSeverity(value: unknown): value is RedFlagSeverity {
  return value === 'low' || value === 'medium' || value === 'high';
}

const DEFAULT_LIMITATION_TEXT =
  'This explanation is general information only and is not medical, legal, or financial advice.';

export interface OnDeviceDetailsOutput {
  readonly documentType: string;
  readonly keyPoints: readonly string[];
  readonly redFlags: readonly RedFlag[];
  readonly glossary: readonly GlossaryItem[];
  readonly questionsToAsk: readonly string[];
  readonly limitations: readonly string[];
}

export type OnDeviceDetailsValidationResult =
  | { readonly ok: true; readonly data: OnDeviceDetailsOutput }
  | { readonly ok: false; readonly error: string };

export const ON_DEVICE_DETAILS_JSON_SCHEMA: Record<string, unknown> = {
  type: 'object',
  additionalProperties: false,
  required: ['documentType', 'keyPoints', 'redFlags', 'glossary', 'questionsToAsk', 'limitations'],
  properties: {
    documentType: { type: 'string' },
    keyPoints: { type: 'array', items: { type: 'string' } },
    redFlags: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['severity', 'text', 'why'],
        properties: {
          severity: { type: 'string', enum: ['low', 'medium', 'high'] },
          text: { type: 'string' },
          why: { type: 'string' },
        },
      },
    },
    glossary: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['term', 'meaning'],
        properties: {
          term: { type: 'string' },
          meaning: { type: 'string' },
        },
      },
    },
    questionsToAsk: { type: 'array', items: { type: 'string' } },
    limitations: { type: 'array', items: { type: 'string' } },
  },
};

/**
 * Validates compact Step 2 on-device structured details (summary excluded) and caps array lengths.
 */
export function parseAndValidateOnDeviceDetails(rawText: string): OnDeviceDetailsValidationResult {
  const cleaned = stripCodeFences(rawText);
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? `Invalid JSON: ${err.message}` : 'Invalid JSON.',
    };
  }

  if (!isRecord(parsed)) {
    return { ok: false, error: 'Root value must be a JSON object.' };
  }
  if (typeof parsed.documentType !== 'string' || parsed.documentType.trim().length === 0) {
    return { ok: false, error: 'Missing or empty "documentType" string.' };
  }
  if (!isStringArray(parsed.keyPoints)) {
    return { ok: false, error: '"keyPoints" must be an array of strings.' };
  }
  if (!isStringArray(parsed.questionsToAsk)) {
    return { ok: false, error: '"questionsToAsk" must be an array of strings.' };
  }
  if (!isStringArray(parsed.limitations)) {
    return { ok: false, error: '"limitations" must be an array of strings.' };
  }
  if (!Array.isArray(parsed.redFlags)) {
    return { ok: false, error: '"redFlags" must be an array.' };
  }
  const redFlags: RedFlag[] = [];
  for (const item of parsed.redFlags.slice(0, 3)) {
    if (
      !isRecord(item) ||
      !isSeverity(item.severity) ||
      typeof item.text !== 'string' ||
      typeof item.why !== 'string'
    ) {
      return {
        ok: false,
        error: 'Each redFlag must have severity ("low"|"medium"|"high"), text, and why.',
      };
    }
    redFlags.push({ severity: item.severity, text: item.text, why: item.why });
  }
  if (!Array.isArray(parsed.glossary)) {
    return { ok: false, error: '"glossary" must be an array.' };
  }
  const glossary: GlossaryItem[] = [];
  for (const item of parsed.glossary.slice(0, 5)) {
    if (!isRecord(item) || typeof item.term !== 'string' || typeof item.meaning !== 'string') {
      return { ok: false, error: 'Each glossary entry must have string "term" and "meaning".' };
    }
    glossary.push({ term: item.term, meaning: item.meaning });
  }

  const limitations =
    parsed.limitations.length > 0 ? parsed.limitations.slice(0, 1) : [DEFAULT_LIMITATION_TEXT];

  return {
    ok: true,
    data: {
      documentType: parsed.documentType.trim(),
      keyPoints: parsed.keyPoints.slice(0, 5),
      redFlags,
      glossary,
      questionsToAsk: parsed.questionsToAsk.slice(0, 5),
      limitations,
    },
  };
}

/**
 * Strictly validates raw model output against `ExplanationOutput`.
 */
export function parseAndValidateExplanation(rawText: string): ValidationResult {
  const cleaned = stripCodeFences(rawText);
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? `Invalid JSON: ${err.message}` : 'Invalid JSON.',
    };
  }

  if (!isRecord(parsed)) {
    return { ok: false, error: 'Root value must be a JSON object.' };
  }

  if (typeof parsed.documentType !== 'string' || parsed.documentType.trim().length === 0) {
    return { ok: false, error: 'Missing or empty "documentType" string.' };
  }
  if (typeof parsed.plainSummary !== 'string' || parsed.plainSummary.trim().length === 0) {
    return { ok: false, error: 'Missing or empty "plainSummary" string.' };
  }
  if (!isStringArray(parsed.keyPoints)) {
    return { ok: false, error: '"keyPoints" must be an array of strings.' };
  }
  if (!isStringArray(parsed.questionsToAsk)) {
    return { ok: false, error: '"questionsToAsk" must be an array of strings.' };
  }
  if (!isStringArray(parsed.limitations)) {
    return { ok: false, error: '"limitations" must be an array of strings.' };
  }

  if (!Array.isArray(parsed.redFlags)) {
    return { ok: false, error: '"redFlags" must be an array.' };
  }
  const redFlags: RedFlag[] = [];
  for (const item of parsed.redFlags) {
    if (
      !isRecord(item) ||
      !isSeverity(item.severity) ||
      typeof item.text !== 'string' ||
      typeof item.why !== 'string'
    ) {
      return {
        ok: false,
        error: 'Each redFlag must have severity ("low"|"medium"|"high"), text, and why.',
      };
    }
    redFlags.push({ severity: item.severity, text: item.text, why: item.why });
  }

  if (!Array.isArray(parsed.glossary)) {
    return { ok: false, error: '"glossary" must be an array.' };
  }
  const glossary: GlossaryItem[] = [];
  for (const item of parsed.glossary) {
    if (!isRecord(item) || typeof item.term !== 'string' || typeof item.meaning !== 'string') {
      return { ok: false, error: 'Each glossary entry must have string "term" and "meaning".' };
    }
    glossary.push({ term: item.term, meaning: item.meaning });
  }

  const limitations =
    parsed.limitations.length > 0 ? parsed.limitations : [DEFAULT_LIMITATION_TEXT];

  return {
    ok: true,
    data: {
      documentType: parsed.documentType.trim(),
      plainSummary: parsed.plainSummary.trim(),
      keyPoints: parsed.keyPoints,
      redFlags,
      glossary,
      questionsToAsk: parsed.questionsToAsk,
      limitations,
    },
  };
}

/**
 * Graceful fallback when structured JSON validation and repair both fail.
 */
export function createDegradedExplanation(rawText: string): ExplanationOutput {
  return {
    documentType: 'Document Summary (Plain-Text Fallback)',
    plainSummary: rawText.trim() || 'No explanation text was returned.',
    keyPoints: [],
    redFlags: [],
    glossary: [],
    questionsToAsk: [],
    limitations: [
      'Structured JSON output could not be validated, so a plain-text fallback is shown.',
      DEFAULT_LIMITATION_TEXT,
    ],
  };
}
