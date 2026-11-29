import { InferenceMode } from 'firebase/ai';
import { describe, expect, it } from 'vitest';
import { parseInferenceMode } from '../src/ai/hybrid';

describe('Veil smoke test', () => {
  it('maps mode strings to Firebase AI Logic InferenceMode values', () => {
    expect(parseInferenceMode('PREFER_ON_DEVICE')).toBe(InferenceMode.PREFER_ON_DEVICE);
    expect(parseInferenceMode('ONLY_ON_DEVICE')).toBe(InferenceMode.ONLY_ON_DEVICE);
    expect(parseInferenceMode('ONLY_IN_CLOUD')).toBe(InferenceMode.ONLY_IN_CLOUD);
  });
});
