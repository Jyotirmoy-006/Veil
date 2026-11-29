import { InferenceMode } from 'firebase/ai';
import type { FirebaseApp } from 'firebase/app';
import { describe, expect, it } from 'vitest';
import {
  ConsentRequiredError,
  FirebaseAIClient,
  grantCloudConsent,
  isValidConsentToken,
  toSafeInferenceError,
} from '../../src/ai/client';

describe('FirebaseAIClient consent gate enforcement', () => {
  const fakeApp = {} as FirebaseApp;

  it('rejects ONLY_IN_CLOUD calls when consentToken is missing or forged', async () => {
    const client = new FirebaseAIClient(fakeApp, 'gemini-4-hydrogen');

    await expect(
      client.generate({
        prompt: 'Explain [NAME_1]',
        mode: InferenceMode.ONLY_IN_CLOUD,
      }),
    ).rejects.toThrow(ConsentRequiredError);

    const forged = { grantedAt: Date.now() };
    expect(isValidConsentToken(forged)).toBe(false);
    expect(isValidConsentToken(grantCloudConsent())).toBe(true);
  });

  it('maps model-not-found and auth errors without leaking redacted payload', () => {
    const modelErr = toSafeInferenceError(
      new Error('404 model not found for prompt [NAME_1] secret'),
      'gemini-4-hydrogen',
    );
    expect(modelErr.message).toContain('gemini-4-hydrogen');
    expect(modelErr.message).not.toContain('[NAME_1]');
    expect(modelErr.message).not.toContain('secret');

    const authErr = toSafeInferenceError(
      new Error('403 App Check token invalid'),
      'gemini-4-hydrogen',
    );
    expect(authErr.message).toContain('App Check');

    const genericErr = toSafeInferenceError(new Error('network timeout'), 'gemini-4-hydrogen');
    expect(genericErr.message).toContain('AI inference failed');
  });
});
