import type { RawMatch } from '../types';
import { isValidVerhoeff } from '../validators/verhoeff';
import { collectRegexMatches, DETECTOR_PRIORITY } from './shared';

/**
 * Aadhaar detector (12 digits, first digit 2-9, optional spaces/hyphens in groups of 4).
 * Confidence rule: requires valid Verhoeff check digit.
 */
export function detectAadhaar(text: string): RawMatch[] {
  const regex = /(?<![\dA-Za-z])[2-9]\d{3}(?:[ -]?\d{4}){2}(?![\dA-Za-z])/g;
  return collectRegexMatches(text, regex, 'AADHAAR', DETECTOR_PRIORITY.AADHAAR, {
    validate: (value) => {
      const digits = value.replace(/[ -]/g, '');
      return digits.length === 12 && isValidVerhoeff(digits);
    },
  });
}
