// @vitest-environment jsdom
import { render } from 'preact';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_ROUTING_THRESHOLDS, type RoutingDecision } from '../../src/ai/routing';
import type { PreparedRedaction } from '../../src/pipeline/explain';
import { ConsentModal } from '../../src/ui/ConsentModal';

describe('ConsentModal component', () => {
  afterEach(() => {
    render(null, document.body);
  });

  const decision: RoutingDecision = {
    route: 'cloud',
    reasons: ['Gemini Nano is unavailable.'],
    thresholds: DEFAULT_ROUTING_THRESHOLDS,
    nanoState: 'unavailable',
    requiresConsent: true,
    canTruncateOrSplit: false,
  };

  const prepared: PreparedRedaction = {
    baseResult: {
      redactedText: 'Patient [NAME_1] has Hemoglobin 9.1 g/dL.',
      entities: [{ type: 'NAME', placeholder: '[NAME_1]', count: 1 }],
      vault: new Map([['[NAME_1]', 'Aarav Mehta']]),
    },
    effectiveText: 'Patient [NAME_1] has Hemoglobin 9.1 g/dL.',
    effectiveEntities: [{ type: 'NAME', placeholder: '[NAME_1]', count: 1 }],
    effectiveVault: new Map([['[NAME_1]', 'Aarav Mehta']]),
    stats: { totalOccurrences: 1, uniqueEntities: 1, byType: { NAME: 1 } },
  };

  it('displays the exact redacted payload and requires explicit click to approve', () => {
    const onApprove = vi.fn();
    const onCancel = vi.fn();
    const onKeepLocal = vi.fn();

    render(
      <ConsentModal
        decision={decision}
        prepared={prepared}
        onApprove={onApprove}
        onCancel={onCancel}
        onKeepLocal={onKeepLocal}
      />,
      document.body,
    );

    expect(document.body.textContent).toContain('Patient [NAME_1] has Hemoglobin 9.1 g/dL.');
    expect(document.body.textContent).toContain('NAME: 1');
    expect(document.body.textContent).not.toContain('Aarav Mehta');
    expect(onApprove).not.toHaveBeenCalled();

    const buttons = Array.from(document.querySelectorAll('button'));
    const cancelBtn = buttons.find((b) => b.textContent === 'Cancel');
    const keepBtn = buttons.find((b) => b.textContent === 'Always keep on device');
    const sendBtn = buttons.find((b) => b.textContent === 'Send redacted text');

    cancelBtn?.click();
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onApprove).not.toHaveBeenCalled();

    keepBtn?.click();
    expect(onKeepLocal).toHaveBeenCalledTimes(1);
    expect(onApprove).not.toHaveBeenCalled();

    sendBtn?.click();
    expect(onApprove).toHaveBeenCalledTimes(1);
  });

  it('closes on Escape key', async () => {
    const onCancel = vi.fn();
    render(
      <ConsentModal
        decision={decision}
        prepared={prepared}
        onApprove={vi.fn()}
        onCancel={onCancel}
        onKeepLocal={vi.fn()}
      />,
      document.body,
    );

    await vi.waitFor(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      expect(onCancel).toHaveBeenCalled();
    });
  });

  it('traps Tab and Shift+Tab focus within the modal', async () => {
    render(
      <ConsentModal
        decision={decision}
        prepared={prepared}
        onApprove={vi.fn()}
        onCancel={vi.fn()}
        onKeepLocal={vi.fn()}
      />,
      document.body,
    );

    const focusables = Array.from(
      document.querySelectorAll<HTMLElement>('button, [href], [tabindex]:not([tabindex="-1"])'),
    );
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    expect(first).toBeDefined();
    expect(last).toBeDefined();

    await vi.waitFor(() => {
      expect(document.activeElement).toBe(first);
    });

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true }));
    expect(document.activeElement).toBe(last);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: false }));
    expect(document.activeElement).toBe(first);
  });
});
