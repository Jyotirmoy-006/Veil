import type { EntityType, RawMatch } from '../types';

/**
 * Priority constants (lower number = higher priority when resolving overlaps).
 */
export const DETECTOR_PRIORITY = {
  CARD: 1,
  AADHAAR: 2,
  BANK_ACCOUNT: 3,
  IFSC: 4,
  PAN: 5,
  EMAIL: 6,
  UPI: 7,
  PHONE: 8,
  DOB: 9,
  PIN_CODE: 10,
  NAME: 11,
} as const satisfies Record<EntityType, number>;

/**
 * Collects non-empty regex matches into `RawMatch[]`, optionally targeting a capture group
 * and/or filtering via a validator predicate.
 */
export function collectRegexMatches(
  text: string,
  regex: RegExp,
  type: EntityType,
  priority: number,
  options?: {
    group?: number;
    validate?: (value: string) => boolean;
  },
): RawMatch[] {
  const matches: RawMatch[] = [];
  const group = options?.group ?? 0;
  const flags = regex.flags.includes('g') ? regex.flags : `${regex.flags}g`;
  const re = new RegExp(regex.source, flags);

  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    const full = match[0];
    const value = group === 0 ? full : match[group];
    if (!value) {
      continue;
    }

    const start = group === 0 ? match.index : match.index + full.indexOf(value);
    const end = start + value.length;

    if (options?.validate && !options.validate(value)) {
      continue;
    }

    matches.push({ type, start, end, value, priority });
  }

  return matches;
}
