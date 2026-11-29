import { describe, expect, it } from 'vitest';
import {
  MAX_INPUT_LENGTH,
  RedactionError,
  redact,
  redactAsync,
  rehydrate,
  summarizePrivacyStats,
} from '../../src/redaction';
import {
  BANK_STATEMENT_FIXTURE,
  LAB_REPORT_FIXTURE,
  LOAN_AGREEMENT_FIXTURE,
  RENTAL_AGREEMENT_FIXTURE,
} from './fixtures';

describe('Redaction pipeline, fixtures, and safety guarantees', () => {
  it('redacts lab report PII while keeping clinical values intact', () => {
    const res = redact(LAB_REPORT_FIXTURE);
    expect(res.redactedText).toContain('Hemoglobin: 9.1 g/dL (Low)');
    expect(res.redactedText).toContain('WBC: 11,200 /uL (High)');
    expect(res.redactedText).toContain('Report Date: 14/11/2026');
    expect(res.redactedText).toContain('Lab Ref: 1045998877');
    expect(res.redactedText).not.toContain('Aarav Mehta');
    expect(res.redactedText).not.toContain('Kavita Rao');
    expect(res.redactedText).not.toContain('98765 43210');
    expect(res.redactedText).not.toContain('aarav.mehta@example.com');
    expect(res.redactedText).not.toContain('560038');
    expect(res.redactedText).not.toContain('19/04/1988');
    expect(rehydrate(res.redactedText, res.vault)).toBe(LAB_REPORT_FIXTURE);
  });

  it('redacts loan agreement, rental agreement, and bank statement fixtures cleanly', () => {
    for (const fixture of [
      LOAN_AGREEMENT_FIXTURE,
      RENTAL_AGREEMENT_FIXTURE,
      BANK_STATEMENT_FIXTURE,
    ]) {
      const res = redact(fixture);
      expect(res.entities.length).toBeGreaterThan(0);
      expect(rehydrate(res.redactedText, res.vault)).toBe(fixture);
    }

    const loan = redact(LOAN_AGREEMENT_FIXTURE);
    expect(loan.redactedText).toContain('Rs. 4,50,000');
    expect(loan.redactedText).toContain('EMI 12500');
    expect(loan.redactedText).not.toContain('ABCDE1234F');
    expect(loan.redactedText).not.toContain('HDFC0001234');
    expect(loan.redactedText).not.toContain('priyanair@okhdfcbank');
  });

  it('assigns the same placeholder to repeated identical values and summarizes stats', () => {
    const res = redact('Name: Aarav Mehta. Again, Name: Aarav Mehta. Also Name: Priya Nair.');
    expect(res.redactedText).toBe('Name: [NAME_1]. Again, Name: [NAME_1]. Also Name: [NAME_2].');
    expect(res.entities).toEqual([
      { type: 'NAME', placeholder: '[NAME_1]', count: 2 },
      { type: 'NAME', placeholder: '[NAME_2]', count: 1 },
    ]);

    const stats = summarizePrivacyStats(res.entities);
    expect(stats).toEqual({
      totalOccurrences: 3,
      uniqueEntities: 2,
      byType: { NAME: 2 },
    });
  });

  it('is idempotent on already-redacted text', () => {
    const first = redact(LOAN_AGREEMENT_FIXTURE);
    const second = redact(first.redactedText);
    expect(second.redactedText).toBe(first.redactedText);
    expect(second.entities).toHaveLength(0);
    expect(second.vault.size).toBe(0);
  });

  it('avoids placeholder collisions when literal [NAME_1] already exists in document', () => {
    const input = 'Template marker [NAME_1] kept; Name: Aarav Mehta';
    const res = redact(input);
    expect(res.redactedText).toBe('Template marker [NAME_1] kept; Name: [NAME_2]');
    expect(res.vault.has('[NAME_1]')).toBe(false);
    expect(res.vault.get('[NAME_2]')).toBe('Aarav Mehta');
    expect(rehydrate(res.redactedText, res.vault)).toBe(input);
  });

  it('handles empty input cleanly', async () => {
    const syncRes = redact('');
    expect(syncRes.redactedText).toBe('');
    expect(syncRes.entities).toHaveLength(0);
    expect(rehydrate('', syncRes.vault)).toBe('');

    const asyncRes = await redactAsync('');
    expect(asyncRes.redactedText).toBe('');
  });

  it('throws RedactionError when input exceeds MAX_INPUT_LENGTH', () => {
    const oversized = 'a'.repeat(MAX_INPUT_LENGTH + 1);
    expect(() => redact(oversized)).toThrow(RedactionError);
    try {
      redact(oversized);
    } catch (err) {
      expect(err).toBeInstanceOf(RedactionError);
      if (err instanceof RedactionError) {
        expect(err.code).toBe('INPUT_TOO_LARGE');
        expect(err.maxLength).toBe(MAX_INPUT_LENGTH);
        expect(err.actualLength).toBe(MAX_INPUT_LENGTH + 1);
      }
    }
  });

  it('finishes quickly on adversarial near-match inputs (no ReDoS)', () => {
    const adversarial = [
      `${'a'.repeat(5000)}@${'b'.repeat(5000)}`,
      `Name: ${'Abc '.repeat(5000)}`,
      `9${'8'.repeat(10000)}`,
      `Account No: ${' '.repeat(5000)}1234567890`,
      `DOB: ${'12/'.repeat(5000)}`,
    ].join('\n');

    expect(adversarial.length).toBeLessThan(MAX_INPUT_LENGTH);

    const start = performance.now();
    const res = redact(adversarial);
    const elapsedMs = performance.now() - start;

    expect(elapsedMs).toBeLessThan(500);
    expect(res.redactedText.length).toBeGreaterThan(0);
  });
});
