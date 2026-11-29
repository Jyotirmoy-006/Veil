import { describe, expect, it } from 'vitest';
import { redact, redactAsync } from '../../src/redaction';

describe('Individual PII detectors & false-positive guards', () => {
  it('detects valid Aadhaar with spaces or hyphens and rejects invalid checksum', () => {
    const valid = redact('Aadhaar 9999-1111-2221 and 9999 1111 2221');
    expect(valid.redactedText).toBe('Aadhaar [AADHAAR_1] and [AADHAAR_2]');

    const invalid = redact('Aadhaar 9999-1111-2227');
    expect(invalid.redactedText).toBe('Aadhaar 9999-1111-2227');
    expect(invalid.entities).toHaveLength(0);
  });

  it('detects PAN and IFSC', () => {
    const res = redact('PAN ABCDE1234F, IFSC HDFC0001234');
    expect(res.redactedText).toBe('PAN [PAN_1], IFSC [IFSC_1]');
  });

  it('detects Indian mobile variants (prefixed or with phone context) and ignores bare 10-digit refs', () => {
    const res = redact(
      'Call +91 98765 43210, 91-9876543210, 09811223344, Mobile: 9123456789, Ref: 9988776655',
    );
    expect(res.redactedText).toBe(
      'Call [PHONE_1], [PHONE_2], [PHONE_3], Mobile: [PHONE_4], Ref: 9988776655',
    );
  });

  it('detects email without double-matching as UPI, and only matches known UPI PSP handles', () => {
    const res = redact('Email alice@example.com, UPI alice@okicici, mention @someone@twitter');
    expect(res.redactedText).toBe('Email [EMAIL_1], UPI [UPI_1], mention @someone@twitter');
    expect(res.entities).toEqual([
      { type: 'EMAIL', placeholder: '[EMAIL_1]', count: 1 },
      { type: 'UPI', placeholder: '[UPI_1]', count: 1 },
    ]);
  });

  it('detects bank account only with account context, not bare reference numbers', () => {
    const withCtx = redact('A/c No: 123456789012 and Ref: 998877665544');
    expect(withCtx.redactedText).toBe('A/c No: [BANK_ACCOUNT_1] and Ref: 998877665544');
  });

  it('detects Luhn-valid cards and ignores Luhn-invalid digit sequences', () => {
    const res = redact('Card 4532 0151 1283 0366 vs invalid 4532 0151 1283 0367');
    expect(res.redactedText).toBe('Card [CARD_1] vs invalid 4532 0151 1283 0367');
  });

  it('detects DOB only with birth label, not report or lease dates', () => {
    const res = redact('Report Date: 14/11/2026 | DOB: 19/04/1988 | born on 1988-04-19');
    expect(res.redactedText).toBe('Report Date: 14/11/2026 | DOB: [DOB_1] | born on [DOB_2]');
  });

  it('detects PIN code only with address context, not financial amounts', () => {
    const res = redact('Bengaluru 560038; Loan Rs. 450000; EMI 125000; Code 560099');
    expect(res.redactedText).toBe(
      'Bengaluru [PIN_CODE_1]; Loan Rs. 450000; EMI 125000; Code 560099',
    );

    const sameClause = redact('Address: MG Road, rent Rs. 450000, PIN 560001; next');
    expect(sameClause.redactedText).toBe(
      'Address: MG Road, rent Rs. 450000, PIN [PIN_CODE_1]; next',
    );
  });

  it('preserves clinical values and financial amounts', () => {
    const clinical =
      'Hemoglobin 9.1 g/dL (low), WBC 11,200, Rs. 4,50,000, EMI 12500, Ref 1234567890';
    const res = redact(clinical);
    expect(res.redactedText).toBe(clinical);
    expect(res.entities).toHaveLength(0);
  });

  it('resolves overlapping matches deterministically (Card > Aadhaar > Bank Account)', () => {
    // 16-digit Luhn-valid card preceded by "Account No:" should classify as CARD, not BANK_ACCOUNT
    const res = redact('Account No: 4532015112830366');
    expect(res.redactedText).toBe('Account No: [CARD_1]');
    expect(res.entities[0]?.type).toBe('CARD');
  });

  it('supports async extra detectors via redactAsync', async () => {
    const plain = await redactAsync('PAN ABCDE1234F');
    expect(plain.redactedText).toBe('PAN [PAN_1]');

    const res = await redactAsync('Patient discussed Acme Corp.', [
      (text) => {
        const idx = text.indexOf('Acme Corp');
        return Promise.resolve(
          idx >= 0
            ? [{ type: 'NAME', start: idx, end: idx + 9, value: 'Acme Corp', priority: 11 }]
            : [],
        );
      },
    ]);
    expect(res.redactedText).toBe('Patient discussed [NAME_1].');
  });
});
