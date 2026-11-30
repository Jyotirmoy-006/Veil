import type { JSX } from 'preact';
import type { PrivacyReceipt } from '../pipeline/explain';

interface PrivacyReceiptSummaryProps {
  readonly receipt: PrivacyReceipt;
  readonly onViewFullReceipt: () => void;
}

function formatBytesLabel(bytes: number): string {
  if (bytes >= 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${String(bytes)} bytes`;
}

/**
 * Compact, always-visible Privacy Receipt strip shown at the top of Results after every run.
 */
export function PrivacyReceiptSummary({
  receipt,
  onViewFullReceipt,
}: PrivacyReceiptSummaryProps): JSX.Element {
  const isLocal = receipt.route === 'on_device';
  const isFailed = receipt.status === 'failed';
  const maskedCount = receipt.stats.totalOccurrences;
  const itemWord = maskedCount === 1 ? 'item' : 'items';

  const summary = isFailed
    ? `${isLocal ? 'On-device' : 'Cloud'} run failed or timed out · 0 bytes left your device · ${String(maskedCount)} ${itemWord} masked`
    : isLocal
      ? `Ran on Gemini Nano · 0 bytes left your device · ${String(maskedCount)} ${itemWord} masked`
      : `Ran in the cloud on redacted text · ${formatBytesLabel(receipt.bytesSent)} sent · ${String(maskedCount)} ${itemWord} masked`;

  return (
    <div
      class={`receipt-summary-strip ${isLocal ? '' : 'receipt-summary-cloud'}`}
      role="status"
      aria-label="Privacy receipt summary"
    >
      <span class="receipt-summary-text">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M12 3L19 6V11C19 15.8 16 19.9 12 21.5C8 19.9 5 15.8 5 11V6L12 3Z"
            stroke="currentColor"
            stroke-width="2"
            stroke-linejoin="round"
          />
          <path
            d="M9 12L11 14L15 10"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
        <span>{summary}</span>
      </span>
      <button type="button" class="btn-secondary btn-sm" onClick={onViewFullReceipt}>
        View full receipt
      </button>
    </div>
  );
}
