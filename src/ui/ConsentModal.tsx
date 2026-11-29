import type { JSX } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import type { RoutingDecision } from '../ai/routing';
import type { PreparedRedaction } from '../pipeline/explain';

interface ConsentModalProps {
  readonly decision: RoutingDecision;
  readonly prepared: PreparedRedaction;
  readonly onApprove: () => void;
  readonly onCancel: () => void;
  readonly onKeepLocal: () => void;
}

export function ConsentModal(props: ConsentModalProps): JSX.Element {
  const { decision, prepared, onApprove, onCancel, onKeepLocal } = props;
  const typeEntries = Object.entries(prepared.stats.byType);
  const modalRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const container = modalRef.current;
    const focusables = container
      ? Array.from(
          container.querySelectorAll<HTMLElement>(
            'button, [href], [tabindex]:not([tabindex="-1"])',
          ),
        )
      : [];
    focusables[0]?.focus();

    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
        return;
      }
      if (e.key === 'Tab' && focusables.length > 0) {
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (!first || !last) {
          return;
        }
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      previouslyFocused?.focus();
    };
  }, [onCancel]);

  return (
    <div class="modal-backdrop" role="presentation">
      <div
        ref={modalRef}
        class="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="consent-title"
        aria-describedby="consent-desc"
      >
        <h2 id="consent-title" class="modal-title">
          Cloud Inference Consent
        </h2>
        <p id="consent-desc" class="muted-text">
          {decision.reasons.join(' ')} Review the exact redacted text below before anything leaves
          your device.
        </p>

        <div class="type-counts" aria-label="Redacted entity counts">
          {typeEntries.length === 0 ? (
            <span class="count-badge">No PII entities detected</span>
          ) : (
            typeEntries.map(([type, count]) => (
              <span key={type} class="count-badge">
                {type}: {String(count)}
              </span>
            ))
          )}
        </div>

        <div class="pane-label">Exact payload to send to Cloud Gemini</div>
        <pre class="consent-payload" tabIndex={0}>
          {prepared.effectiveText}
        </pre>

        <div class="modal-actions">
          <button type="button" class="btn-primary" onClick={onApprove}>
            Send redacted text
          </button>
          <button type="button" class="btn-secondary" onClick={onKeepLocal}>
            Always keep on device
          </button>
          <button type="button" class="btn-ghost" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
