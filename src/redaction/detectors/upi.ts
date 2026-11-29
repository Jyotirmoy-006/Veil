import type { RawMatch } from '../types';
import { collectRegexMatches, DETECTOR_PRIORITY } from './shared';

/**
 * Allowlist of common Indian UPI PSP handles to prevent false positives on
 * social @mentions or non-UPI handles.
 */
export const KNOWN_UPI_HANDLES: ReadonlySet<string> = new Set([
  'ybl',
  'oksbi',
  'okhdfcbank',
  'okicici',
  'okaxis',
  'paytm',
  'apl',
  'upi',
  'ibl',
  'axl',
  'sbi',
  'hdfcbank',
  'icici',
  'axisbank',
  'kotak',
  'pnb',
  'barodampay',
  'fbl',
  'indus',
  'yesbank',
  'idbi',
  'federal',
  'citi',
  'hsbc',
  'rbl',
  'abfspay',
  'airtel',
  'jio',
  'slice',
  'waaxis',
  'wahdfcbank',
  'waicici',
  'wasbi',
  'pingpay',
  'tapicici',
  'ikwik',
  'freecharge',
  'mobikwik',
  'gpay',
  'amazonpay',
  'fam',
  'jupiteraxis',
  'naviaxis',
  'ptyes',
  'ptaxis',
  'pthdfc',
  'ptsbi',
]);

/**
 * UPI ID detector (`handle@psp` without a dot-separated TLD).
 * Confidence rule: requires `@` followed by a known Indian PSP handle from
 * `KNOWN_UPI_HANDLES` and runs at lower priority than EMAIL.
 */
export function detectUpi(text: string): RawMatch[] {
  const regex = /(?<![A-Za-z0-9._%+-])[A-Za-z0-9._-]{2,64}@([a-zA-Z]{2,32})(?![A-Za-z0-9.])/g;
  return collectRegexMatches(text, regex, 'UPI', DETECTOR_PRIORITY.UPI, {
    validate: (value) => {
      const atIdx = value.indexOf('@');
      if (atIdx < 0) {
        return false;
      }
      const handle = value.slice(atIdx + 1).toLowerCase();
      return KNOWN_UPI_HANDLES.has(handle);
    },
  });
}
