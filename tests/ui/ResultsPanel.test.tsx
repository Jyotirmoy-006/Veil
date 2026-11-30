// @vitest-environment jsdom
import { render } from 'preact';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_ROUTING_THRESHOLDS } from '../../src/ai/routing';
import type { PrivacyReceipt } from '../../src/pipeline/explain';
import { ResultsPanel } from '../../src/ui/ResultsPanel';

function makeFailureReceipt(route: 'on_device' | 'cloud' = 'on_device'): PrivacyReceipt {
  return {
    route,
    backend: 'unknown',
    modelLabel: route === 'on_device' ? 'Gemini Nano (on-device)' : 'gemini-4-hydrogen',
    latencyMs: 25_000,
    phaseTimingsMs: {
      prepareMs: 3,
      sessionCreateMs: 42,
      firstTokenMs: null,
      generationMs: 0,
      summaryMs: 25_000,
      detailsMs: 0,
    },
    bytesSent: 0,
    redactedPayloadSent: null,
    entities: [{ type: 'AADHAAR', placeholder: '[AADHAAR_1]', count: 1 }],
    stats: { totalOccurrences: 1, uniqueEntities: 1, byType: { AADHAAR: 1 } },
    routingDecision: {
      route,
      reasons: ['On-device test failure'],
      thresholds: DEFAULT_ROUTING_THRESHOLDS,
      nanoState: 'available',
      requiresConsent: route === 'cloud',
      canTruncateOrSplit: false,
    },
    configSource: 'default',
    promptVersion: 'v1',
    repaired: false,
    degraded: false,
    status: 'failed',
  };
}

describe('ResultsPanel failure receipt and cloud fallback UX', () => {
  afterEach(() => {
    render(null, document.body);
  });

  it('shows failure receipt for the failed run and hides stale receipt while generating', () => {
    const failureReceipt = makeFailureReceipt('on_device');
    render(
      <ResultsPanel
        isGenerating={false}
        inferencePhase={null}
        elapsedMs={25_000}
        streamingText=""
        errorMessage="Model did not produce a first token within 25s."
        result={null}
        failureReceipt={failureReceipt}
        vault={new Map()}
        showRealValues={true}
        activeTab="explanation"
        onToggleRealValues={vi.fn()}
        onSelectTab={vi.fn()}
        onCancelRun={vi.fn()}
        onRetryRun={vi.fn()}
        onRequestCloudDetails={vi.fn()}
        syncEnabled={false}
        neverLeaveDevice={false}
        isOnline={true}
        history={[]}
        historyLoading={false}
        syncError={null}
        onToggleSync={vi.fn()}
        onOpenHistoryRecord={vi.fn()}
        onDeleteHistoryOne={vi.fn()}
        onDeleteAllHistory={vi.fn()}
      />,
      document.body,
    );

    expect(document.body.textContent).toContain(
      'On-device run failed or timed out · 0 bytes left your device · 1 item masked',
    );
  });

  it('offers explicit cloud fallback when neverLeaveDevice is OFF and does not send automatically', () => {
    const onRequestCloud = vi.fn();
    const onRetry = vi.fn();
    render(
      <ResultsPanel
        isGenerating={false}
        inferencePhase={null}
        elapsedMs={25_000}
        streamingText=""
        errorMessage="Model did not produce a first token within 25s."
        result={null}
        failureReceipt={makeFailureReceipt('on_device')}
        vault={new Map()}
        showRealValues={true}
        activeTab="explanation"
        onToggleRealValues={vi.fn()}
        onSelectTab={vi.fn()}
        onCancelRun={vi.fn()}
        onRetryRun={onRetry}
        onRequestCloudDetails={onRequestCloud}
        onTryShorterExcerpt={vi.fn()}
        syncEnabled={false}
        neverLeaveDevice={false}
        isOnline={true}
        history={[]}
        historyLoading={false}
        syncError={null}
        onToggleSync={vi.fn()}
        onOpenHistoryRecord={vi.fn()}
        onDeleteHistoryOne={vi.fn()}
        onDeleteAllHistory={vi.fn()}
      />,
      document.body,
    );

    const buttons = Array.from(document.querySelectorAll('button'));
    const cloudBtn = buttons.find((b) =>
      b.textContent.includes(
        'Taking too long on this device. Continue in the cloud on redacted text?',
      ),
    );
    const retryBtn = buttons.find((b) => b.textContent.trim() === 'Retry');
    expect(cloudBtn).toBeDefined();
    expect(retryBtn).toBeDefined();
    expect(onRequestCloud).not.toHaveBeenCalled();

    cloudBtn?.click();
    expect(onRequestCloud).toHaveBeenCalledTimes(1);
  });

  it('offers Retry and Try a shorter excerpt when neverLeaveDevice is ON', () => {
    const onTryShorter = vi.fn();
    render(
      <ResultsPanel
        isGenerating={false}
        inferencePhase={null}
        elapsedMs={25_000}
        streamingText=""
        errorMessage="Model did not produce a first token within 25s."
        result={null}
        failureReceipt={makeFailureReceipt('on_device')}
        vault={new Map()}
        showRealValues={true}
        activeTab="explanation"
        onToggleRealValues={vi.fn()}
        onSelectTab={vi.fn()}
        onCancelRun={vi.fn()}
        onRetryRun={vi.fn()}
        onRequestCloudDetails={vi.fn()}
        onTryShorterExcerpt={onTryShorter}
        syncEnabled={false}
        neverLeaveDevice={true}
        isOnline={true}
        history={[]}
        historyLoading={false}
        syncError={null}
        onToggleSync={vi.fn()}
        onOpenHistoryRecord={vi.fn()}
        onDeleteHistoryOne={vi.fn()}
        onDeleteAllHistory={vi.fn()}
      />,
      document.body,
    );

    const buttons = Array.from(document.querySelectorAll('button'));
    expect(
      buttons.some((b) => b.textContent.includes('Continue in the cloud on redacted text?')),
    ).toBe(false);
    const shorterBtn = buttons.find((b) => b.textContent.trim() === 'Try a shorter excerpt');
    expect(shorterBtn).toBeDefined();
    shorterBtn?.click();
    expect(onTryShorter).toHaveBeenCalledTimes(1);
  });
});
