import { detectAadhaar } from './detectors/aadhaar';
import { detectBankAccount } from './detectors/bankAccount';
import { detectCard } from './detectors/card';
import { detectDob } from './detectors/dob';
import { detectEmail } from './detectors/email';
import { detectIfsc } from './detectors/ifsc';
import { detectName } from './detectors/name';
import { detectPan } from './detectors/pan';
import { detectPhone } from './detectors/phone';
import { detectPinCode } from './detectors/pinCode';
import { detectUpi } from './detectors/upi';
import {
  MAX_INPUT_LENGTH,
  RedactionError,
  type AsyncDetector,
  type EntityType,
  type RawMatch,
  type RedactionResult,
  type SyncDetector,
} from './types';

/**
 * Ordered list of built-in synchronous detectors.
 * Overlap resolution sorts by priority (lowest number wins), then longest match.
 */
const BUILTIN_DETECTORS: readonly SyncDetector[] = [
  detectCard,
  detectAadhaar,
  detectBankAccount,
  detectIfsc,
  detectPan,
  detectEmail,
  detectUpi,
  detectPhone,
  detectDob,
  detectPinCode,
  detectName,
];

const EXISTING_PLACEHOLDER_RE = /\[([A-Z_]+)_(\d+)\]/g;

function validateInputLength(text: string): void {
  if (text.length > MAX_INPUT_LENGTH) {
    throw new RedactionError(
      'INPUT_TOO_LARGE',
      `Input length (${String(text.length)}) exceeds maximum allowed (${String(MAX_INPUT_LENGTH)}).`,
      MAX_INPUT_LENGTH,
      text.length,
    );
  }
}

/**
 * Resolves overlapping raw matches deterministically:
 * 1. Higher priority (lower `priority` number) wins.
 * 2. Longer span wins on equal priority.
 * 3. Earlier start offset wins as final tie-breaker.
 */
function resolveOverlaps(rawMatches: readonly RawMatch[]): RawMatch[] {
  const sorted = [...rawMatches].sort((a, b) => {
    if (a.priority !== b.priority) {
      return a.priority - b.priority;
    }
    const lenDiff = b.end - b.start - (a.end - a.start);
    if (lenDiff !== 0) {
      return lenDiff;
    }
    return a.start - b.start;
  });

  const accepted: RawMatch[] = [];
  for (const candidate of sorted) {
    const overlaps = accepted.some(
      (existing) => candidate.start < existing.end && candidate.end > existing.start,
    );
    if (!overlaps) {
      accepted.push(candidate);
    }
  }

  return accepted.sort((a, b) => a.start - b.start);
}

/**
 * Scans the input text for any literal `[TYPE_N]` tokens so newly assigned
 * placeholders skip those numbers and never collide with existing document text.
 */
function collectReservedPlaceholders(text: string): Set<string> {
  const reserved = new Set<string>();
  const re = new RegExp(EXISTING_PLACEHOLDER_RE.source, EXISTING_PLACEHOLDER_RE.flags);
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    reserved.add(match[0]);
  }
  return reserved;
}

function buildRedactionResult(text: string, rawMatches: readonly RawMatch[]): RedactionResult {
  const resolved = resolveOverlaps(rawMatches);
  if (resolved.length === 0) {
    return {
      redactedText: text,
      entities: [],
      vault: new Map<string, string>(),
    };
  }

  const reservedPlaceholders = collectReservedPlaceholders(text);
  const valueToPlaceholder = new Map<string, string>();
  const typeCounters = new Map<EntityType, number>();
  const entityMap = new Map<string, { type: EntityType; placeholder: string; count: number }>();
  const vault = new Map<string, string>();

  const chunks: string[] = [];
  let cursor = 0;

  for (const match of resolved) {
    chunks.push(text.slice(cursor, match.start));

    const dedupeKey = `${match.type}\0${match.value}`;
    let placeholder = valueToPlaceholder.get(dedupeKey);

    if (!placeholder) {
      let nextNum = (typeCounters.get(match.type) ?? 0) + 1;
      let candidate = `[${match.type}_${String(nextNum)}]`;
      while (reservedPlaceholders.has(candidate)) {
        nextNum += 1;
        candidate = `[${match.type}_${String(nextNum)}]`;
      }
      typeCounters.set(match.type, nextNum);
      reservedPlaceholders.add(candidate);
      placeholder = candidate;
      valueToPlaceholder.set(dedupeKey, placeholder);
      vault.set(placeholder, match.value);
      entityMap.set(placeholder, { type: match.type, placeholder, count: 0 });
    }

    const entry = entityMap.get(placeholder);
    if (entry) {
      entry.count += 1;
    }

    chunks.push(placeholder);
    cursor = match.end;
  }

  chunks.push(text.slice(cursor));

  return {
    redactedText: chunks.join(''),
    entities: Array.from(entityMap.values()),
    vault,
  };
}

/**
 * Redacts PII from `text` synchronously using Veil's local deterministic detectors.
 * Same original value of the same type always receives the same placeholder.
 * Throws `RedactionError` if `text.length > MAX_INPUT_LENGTH`.
 */
export function redact(text: string): RedactionResult {
  validateInputLength(text);
  if (text.length === 0) {
    return { redactedText: '', entities: [], vault: new Map<string, string>() };
  }

  const rawMatches: RawMatch[] = [];
  for (const detector of BUILTIN_DETECTORS) {
    rawMatches.push(...detector(text));
  }

  return buildRedactionResult(text, rawMatches);
}

/**
 * Asynchronous redaction pipeline supporting optional extra detectors
 * (such as a future on-device Gemini Nano NER pass) alongside built-in detectors.
 */
export async function redactAsync(
  text: string,
  extraDetectors: readonly AsyncDetector[] = [],
): Promise<RedactionResult> {
  validateInputLength(text);
  if (text.length === 0) {
    return { redactedText: '', entities: [], vault: new Map<string, string>() };
  }

  const rawMatches: RawMatch[] = [];
  for (const detector of BUILTIN_DETECTORS) {
    rawMatches.push(...detector(text));
  }

  if (extraDetectors.length > 0) {
    const extraResults = await Promise.all(extraDetectors.map((detector) => detector(text)));
    for (const matches of extraResults) {
      rawMatches.push(...matches);
    }
  }

  return buildRedactionResult(text, rawMatches);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Restores original values in `text` locally using the in-memory `vault`.
 * Uses a single-pass replacement so restored values containing literal bracketed
 * tokens are never re-substituted.
 */
export function rehydrate(text: string, vault: ReadonlyMap<string, string>): string {
  if (vault.size === 0 || text.length === 0) {
    return text;
  }

  const keys = Array.from(vault.keys()).sort((a, b) => b.length - a.length);
  const pattern = new RegExp(keys.map(escapeRegExp).join('|'), 'g');

  return text.replace(pattern, (matched) => vault.get(matched) ?? matched);
}
