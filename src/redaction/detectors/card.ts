import type { RawMatch } from '../types';
import { isValidLuhn } from '../validators/luhn';
import { collectRegexMatches, DETECTOR_PRIORITY } from './shared';

/**
 * Payment card detector (13-19 digits with optional spaces/hyphens).
 * Confidence rule: requires valid Luhn mod-10 checksum.
 */
export function detectCard(text: string): RawMatch[] {
  const regex = /(?<![\dA-Za-z])\d(?:[ -]?\d){12,18}(?![\dA-Za-z])/g;
  return collectRegexMatches(text, regex, 'CARD', DETECTOR_PRIORITY.CARD, {
    validate: (value) => {
      const digits = value.replace(/[ -]/g, '');
      return digits.length >= 13 && digits.length <= 19 && isValidLuhn(digits);
    },
  });
}
