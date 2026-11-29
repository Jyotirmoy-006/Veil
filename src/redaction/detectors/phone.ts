import type { RawMatch } from '../types';
import { DETECTOR_PRIORITY } from './shared';

const PREFIXED_PHONE_RE =
  /(?<![\dA-Za-z])(?:\+91[ -]?|91[ -]?|0)[6-9](?:[ -]?\d){9}(?![\dA-Za-z])/g;
const BARE_PHONE_RE = /(?<![\dA-Za-z+])[6-9](?:[ -]?\d){9}(?![\dA-Za-z])/g;
const PHONE_CONTEXT_RE = /\b(?:phone|mobile|mob|contact|tel|telephone|whatsapp)\b/i;
const CONTEXT_LOOKBEHIND_CHARS = 30;

function extractPrefixClause(text: string, start: number): string {
  const rawStart = Math.max(0, start - CONTEXT_LOOKBEHIND_CHARS);
  let clauseStart = rawStart;
  for (let i = start - 1; i >= rawStart; i -= 1) {
    const ch = text[i];
    if (ch === '\n' || ch === ';' || ch === ',' || ch === '|') {
      clauseStart = i + 1;
      break;
    }
  }
  return text.slice(clauseStart, start);
}

/**
 * Indian mobile number detector.
 * Confidence rule: matches 10-digit numbers starting 6-9 ONLY when prefixed with
 * `+91`, `91`, or `0`, OR when a phone/mobile/contact/tel keyword appears within
 * 30 characters before the number.
 */
export function detectPhone(text: string): RawMatch[] {
  const matches: RawMatch[] = [];
  const coveredSpans = new Set<string>();

  const prefixedRe = new RegExp(PREFIXED_PHONE_RE.source, PREFIXED_PHONE_RE.flags);
  let match: RegExpExecArray | null;
  while ((match = prefixedRe.exec(text)) !== null) {
    const start = match.index;
    const end = start + match[0].length;
    coveredSpans.add(`${String(start)}:${String(end)}`);
    matches.push({
      type: 'PHONE',
      start,
      end,
      value: match[0],
      priority: DETECTOR_PRIORITY.PHONE,
    });
  }

  const bareRe = new RegExp(BARE_PHONE_RE.source, BARE_PHONE_RE.flags);
  while ((match = bareRe.exec(text)) !== null) {
    const start = match.index;
    const end = start + match[0].length;

    // Skip if already covered by a prefixed match (e.g. inside `+91 98765 43210`)
    const overlapsPrefixed = matches.some((m) => start >= m.start && end <= m.end);
    if (overlapsPrefixed) {
      continue;
    }

    const prefixWindow = extractPrefixClause(text, start);
    if (!PHONE_CONTEXT_RE.test(prefixWindow)) {
      continue;
    }

    const spanKey = `${String(start)}:${String(end)}`;
    if (!coveredSpans.has(spanKey)) {
      coveredSpans.add(spanKey);
      matches.push({
        type: 'PHONE',
        start,
        end,
        value: match[0],
        priority: DETECTOR_PRIORITY.PHONE,
      });
    }
  }

  return matches;
}
