import type { RawMatch } from '../types';
import { collectRegexMatches, DETECTOR_PRIORITY } from './shared';

/**
 * Indian Financial System Code (IFSC) detector.
 * Confidence rule: strict 11-character format `[A-Z]{4}0[A-Z0-9]{6}` with word boundaries.
 */
export function detectIfsc(text: string): RawMatch[] {
  const regex = /(?<![A-Z0-9])[A-Z]{4}0[A-Z0-9]{6}(?![A-Z0-9])/g;
  return collectRegexMatches(text, regex, 'IFSC', DETECTOR_PRIORITY.IFSC);
}
