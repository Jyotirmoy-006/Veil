import type { RawMatch } from '../types';
import { collectRegexMatches, DETECTOR_PRIORITY } from './shared';

const DATE_VALUE =
  '(?:\\d{1,2}[/-]\\d{1,2}[/-]\\d{2,4}|\\d{4}[/-]\\d{1,2}[/-]\\d{1,2}|\\d{1,2}\\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]{0,6}\\s+\\d{2,4}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]{0,6}\\s+\\d{1,2},?\\s+\\d{2,4})';

const DOB_REGEX = new RegExp(
  `\\b(?:D\\.?O\\.?B\\.?|Date\\s+of\\s+Birth|Birth\\s+Date|born(?:\\s+on)?)\\s*[:\\-]?\\s*(${DATE_VALUE})(?![\\dA-Za-z])`,
  'gi',
);

/**
 * Date of birth detector.
 * Confidence rule: matches ONLY when immediately preceded by an explicit DOB / birth label,
 * leaving report dates, billing dates, and lease dates untouched.
 */
export function detectDob(text: string): RawMatch[] {
  return collectRegexMatches(text, DOB_REGEX, 'DOB', DETECTOR_PRIORITY.DOB, { group: 1 });
}
