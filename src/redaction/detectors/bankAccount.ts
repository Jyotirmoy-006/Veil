import type { RawMatch } from '../types';
import { DETECTOR_PRIORITY } from './shared';

const ACCOUNT_CONTEXT_RE =
  /\b(?:a\/c(?:\s*no\.?)?|account(?:\s+(?:no\.?|number))?|acct(?:\s*no\.?)?|acc\.?\s*no\.?)\b/gi;
const ACCOUNT_DIGITS_RE = /(?<!\d)\d{9,18}(?!\d)/g;
const CONTEXT_WINDOW_CHARS = 45;

/**
 * Bank account number detector (9-18 digits).
 * Confidence rule: matches ONLY when preceded within 45 characters by an explicit
 * account context keyword ("A/c", "account", "acct", "acc no").
 */
export function detectBankAccount(text: string): RawMatch[] {
  const matches: RawMatch[] = [];
  const seenSpans = new Set<string>();
  const contextRe = new RegExp(ACCOUNT_CONTEXT_RE.source, ACCOUNT_CONTEXT_RE.flags);

  let ctxMatch: RegExpExecArray | null;
  while ((ctxMatch = contextRe.exec(text)) !== null) {
    const windowStart = ctxMatch.index + ctxMatch[0].length;
    const windowEnd = Math.min(text.length, windowStart + CONTEXT_WINDOW_CHARS);
    const slice = text.slice(windowStart, windowEnd);

    const digitsRe = new RegExp(ACCOUNT_DIGITS_RE.source, ACCOUNT_DIGITS_RE.flags);
    const digitMatch = digitsRe.exec(slice);
    if (!digitMatch) {
      continue;
    }

    const start = windowStart + digitMatch.index;
    const end = start + digitMatch[0].length;
    const spanKey = `${String(start)}:${String(end)}`;
    if (seenSpans.has(spanKey)) {
      continue;
    }

    seenSpans.add(spanKey);
    matches.push({
      type: 'BANK_ACCOUNT',
      start,
      end,
      value: digitMatch[0],
      priority: DETECTOR_PRIORITY.BANK_ACCOUNT,
    });
  }

  return matches;
}
