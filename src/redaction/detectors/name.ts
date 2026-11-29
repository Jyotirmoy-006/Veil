import type { RawMatch } from '../types';
import { collectRegexMatches, DETECTOR_PRIORITY } from './shared';

/**
 * NOTE: Regex-based name detection is intentionally best-effort and relies on
 * explicit labels and honorifics to avoid false positives on clinical terms or
 * capitalized headings. An optional on-device LLM pass will be wired into
 * `redactAsync(..., extraDetectors)` in a future milestone for broader recall.
 */
const NAME_PART = '[A-Z][a-z]{1,24}(?:[ \\t]+[A-Z]\\.?|[ \\t]+[A-Z][a-z]{1,24}){0,3}';

const LABELED_NAME_RE = new RegExp(
  `\\b(?:Patient[ \\t]+Name|Full[ \\t]+Name|Applicant[ \\t]+Name|Customer[ \\t]+Name|Account[ \\t]+Holder|Name|Borrower|Co-Borrower|Tenant|Landlord|Lessor|Lessee|Guarantor|Witness):[ \\t]*(${NAME_PART})(?=\\s|$|[,.;:)\\]])`,
  'g',
);

const HONORIFIC_NAME_RE = new RegExp(
  `\\b(?:Mr\\.|Mrs\\.|Ms\\.|Dr\\.|Shri|Smt\\.?)[ \\t]+(${NAME_PART})(?=\\s|$|[,.;:)\\]])`,
  'g',
);

/**
 * Label- and honorific-based person name detector.
 * Confidence rule: requires an explicit role/name label or honorific prefix.
 */
export function detectName(text: string): RawMatch[] {
  const labeled = collectRegexMatches(text, LABELED_NAME_RE, 'NAME', DETECTOR_PRIORITY.NAME, {
    group: 1,
  });
  const honorific = collectRegexMatches(text, HONORIFIC_NAME_RE, 'NAME', DETECTOR_PRIORITY.NAME, {
    group: 1,
  });
  return [...labeled, ...honorific];
}
