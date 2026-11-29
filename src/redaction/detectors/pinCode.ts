import type { RawMatch } from '../types';
import { DETECTOR_PRIORITY } from './shared';

const PIN_CANDIDATE_RE = /(?<!\d)[1-9]\d{5}(?!\d)/g;
const ADDRESS_CONTEXT_RE =
  /\b(?:pin(?:\s*code)?|pincode|postal|address|residing|situated|road|rd|street|st|nagar|colony|sector|flat|apt|apartment|building|floor|lane|avenue|layout|cross|main|bengaluru|bangalore|mumbai|delhi|chennai|hyderabad|pune|kolkata|karnataka|maharashtra|tamil\s+nadu|telangana|gujarat|india)\b/i;
const FINANCIAL_PREFIX_RE = /(?:rs\.?|inr|₹|emi)\s*$/i;

const LOOKBEHIND_CHARS = 60;
const LOOKAHEAD_CHARS = 20;

function extractClauseSlice(text: string, start: number, end: number): string {
  const rawStart = Math.max(0, start - LOOKBEHIND_CHARS);
  const rawEnd = Math.min(text.length, end + LOOKAHEAD_CHARS);

  let clauseStart = rawStart;
  for (let i = start - 1; i >= rawStart; i -= 1) {
    const ch = text[i];
    if (ch === '\n' || ch === ';') {
      clauseStart = i + 1;
      break;
    }
  }

  let clauseEnd = rawEnd;
  for (let i = end; i < rawEnd; i += 1) {
    const ch = text[i];
    if (ch === '\n' || ch === ';') {
      clauseEnd = i;
      break;
    }
  }

  return text.slice(clauseStart, clauseEnd);
}

/**
 * Indian 6-digit PIN code detector.
 * Confidence rule: matches `[1-9]\d{5}` ONLY when address-context keywords appear
 * in the same clause (within 60 chars before or 20 chars after) and not preceded by currency/EMI.
 */
export function detectPinCode(text: string): RawMatch[] {
  const matches: RawMatch[] = [];
  const re = new RegExp(PIN_CANDIDATE_RE.source, PIN_CANDIDATE_RE.flags);

  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    const start = match.index;
    const end = start + match[0].length;
    const immediatePrefix = text.slice(Math.max(0, start - 12), start);
    if (FINANCIAL_PREFIX_RE.test(immediatePrefix)) {
      continue;
    }

    const contextSlice = extractClauseSlice(text, start, end);
    if (!ADDRESS_CONTEXT_RE.test(contextSlice)) {
      continue;
    }

    matches.push({
      type: 'PIN_CODE',
      start,
      end,
      value: match[0],
      priority: DETECTOR_PRIORITY.PIN_CODE,
    });
  }

  return matches;
}
