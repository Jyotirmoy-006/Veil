import type { RawMatch } from '../types';
import { collectRegexMatches, DETECTOR_PRIORITY } from './shared';

/**
 * Indian Permanent Account Number (PAN) detector.
 * Confidence rule: strict 10-character format `[A-Z]{5}[0-9]{4}[A-Z]` with boundaries.
 */
export function detectPan(text: string): RawMatch[] {
  const regex = /(?<![A-Z0-9])[A-Z]{5}[0-9]{4}[A-Z](?![A-Z0-9])/g;
  return collectRegexMatches(text, regex, 'PAN', DETECTOR_PRIORITY.PAN);
}
