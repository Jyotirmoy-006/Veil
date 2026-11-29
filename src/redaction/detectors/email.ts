import type { RawMatch } from '../types';
import { collectRegexMatches, DETECTOR_PRIORITY } from './shared';

/**
 * Email address detector.
 * Confidence rule: standard local@domain.tld format with bounded local/domain parts.
 * Runs at higher priority than UPI so emails are never double-matched as UPI IDs.
 */
export function detectEmail(text: string): RawMatch[] {
  const regex =
    /(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]{1,63}(?:\.[A-Za-z0-9-]{1,63})+(?![A-Za-z0-9._%+-])/g;
  return collectRegexMatches(text, regex, 'EMAIL', DETECTOR_PRIORITY.EMAIL);
}
