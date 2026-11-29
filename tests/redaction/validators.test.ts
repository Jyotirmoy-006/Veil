import { describe, expect, it } from 'vitest';
import { isValidLuhn } from '../../src/redaction/validators/luhn';
import { isValidVerhoeff } from '../../src/redaction/validators/verhoeff';

describe('Verhoeff validator', () => {
  it('accepts valid 12-digit Aadhaar checksums', () => {
    expect(isValidVerhoeff('999911112221')).toBe(true);
    expect(isValidVerhoeff('234567890124')).toBe(true);
  });

  it('rejects invalid checksums and non-digit inputs', () => {
    expect(isValidVerhoeff('999911112227')).toBe(false);
    expect(isValidVerhoeff('999911112262')).toBe(false);
    expect(isValidVerhoeff('9999-1111-2226')).toBe(false);
    expect(isValidVerhoeff('')).toBe(false);
  });
});

describe('Luhn validator', () => {
  it('accepts valid payment card numbers', () => {
    expect(isValidLuhn('4532015112830366')).toBe(true);
    expect(isValidLuhn('4111111111111111')).toBe(true);
  });

  it('rejects invalid card numbers and non-digit inputs', () => {
    expect(isValidLuhn('4532015112830367')).toBe(false);
    expect(isValidLuhn('4111111111111112')).toBe(false);
    expect(isValidLuhn('4532-0151')).toBe(false);
    expect(isValidLuhn('')).toBe(false);
  });
});
