import { describe, expect, it } from 'vitest';
import { DEFAULT_ROUTING_THRESHOLDS } from '../../src/ai/routing';
import { buildSyncedPayload } from '../../src/firebase/sync';
import type { PrivacyReceipt } from '../../src/pipeline/explain';
import { clearVeilSession, getVeilState, setVeilState } from '../../src/state/store';

describe('Optional Sync payload builder & state defaults', () => {
  it('defaults syncEnabled to false and clears session cleanly', () => {
    clearVeilSession();
    expect(getVeilState().syncEnabled).toBe(false);
    setVeilState({ syncEnabled: true, neverLeaveDevice: true });
    clearVeilSession();
    expect(getVeilState().syncEnabled).toBe(false);
  });
  it('includes only placeholder-safe explanation, entityCounts, and route metadata (no raw PII or vault)', () => {
    const explanation = {
      documentType: 'Lab Report',
      plainSummary: 'Patient [NAME_1] has low hemoglobin.',
      keyPoints: ['Hemoglobin 9.1 g/dL'],
      redFlags: [],
      glossary: [],
      questionsToAsk: [],
      limitations: ['Not medical advice.'],
    };

    const receipt: PrivacyReceipt = {
      route: 'on_device',
      backend: 'on_device',
      modelLabel: 'Gemini Nano (on-device)',
      latencyMs: 50,
      bytesSent: 0,
      redactedPayloadSent: null,
      entities: [{ type: 'NAME', placeholder: '[NAME_1]', count: 1 }],
      stats: { totalOccurrences: 1, uniqueEntities: 1, byType: { NAME: 1 } },
      routingDecision: {
        route: 'on_device',
        reasons: ['Local'],
        thresholds: DEFAULT_ROUTING_THRESHOLDS,
        nanoState: 'available',
        requiresConsent: false,
        canTruncateOrSplit: false,
      },
      configSource: 'default',
      promptVersion: 'v1',
      repaired: false,
      degraded: false,
    };

    const payload = buildSyncedPayload(explanation, receipt);
    expect(Object.keys(payload).sort()).toEqual([
      'documentType',
      'entityCounts',
      'explanation',
      'promptVersion',
      'route',
    ]);
    expect(JSON.stringify(payload)).not.toContain('Aarav Mehta');
  });
});
