// @vitest-environment jsdom
import { render } from 'preact';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_ROUTING_THRESHOLDS } from '../../src/ai/routing';
import type { PrivacyReceipt } from '../../src/pipeline/explain';
import { PrivacyReceiptSummary } from '../../src/ui/PrivacyReceiptSummary';

function makeReceipt(route: 'on_device' | 'cloud'): PrivacyReceipt {
  return {
    route,
    backend: route === 'on_device' ? 'on_device' : 'in_cloud',
    modelLabel: route === 'on_device' ? 'Gemini Nano (on-device)' : 'gemini-4-hydrogen',
    latencyMs: 35,
    bytesSent: route === 'on_device' ? 0 : 1240,
    redactedPayloadSent: route === 'on_device' ? null : 'Redacted text',
    entities: [{ type: 'NAME', placeholder: '[NAME_1]', count: 3 }],
    stats: { totalOccurrences: 3, uniqueEntities: 1, byType: { NAME: 3 } },
    routingDecision: {
      route,
      reasons: ['Test'],
      thresholds: DEFAULT_ROUTING_THRESHOLDS,
      nanoState: route === 'on_device' ? 'available' : 'unavailable',
      requiresConsent: route === 'cloud',
      canTruncateOrSplit: false,
    },
    configSource: 'default',
    promptVersion: 'v1',
    repaired: false,
    degraded: false,
  };
}

describe('PrivacyReceiptSummary strip', () => {
  afterEach(() => {
    render(null, document.body);
  });

  it('shows 0 bytes left device for on-device runs and opens full receipt on click', () => {
    const onView = vi.fn();
    render(
      <PrivacyReceiptSummary receipt={makeReceipt('on_device')} onViewFullReceipt={onView} />,
      document.body,
    );

    expect(document.body.textContent).toContain(
      'Ran on Gemini Nano · 0 bytes left your device · 3 items masked',
    );
    document.querySelector('button')?.click();
    expect(onView).toHaveBeenCalledTimes(1);
  });

  it('shows redacted KB sent for cloud runs', () => {
    render(
      <PrivacyReceiptSummary receipt={makeReceipt('cloud')} onViewFullReceipt={vi.fn()} />,
      document.body,
    );

    expect(document.body.textContent).toContain(
      'Ran in the cloud on redacted text · 1.2 KB sent · 3 items masked',
    );
  });
});
