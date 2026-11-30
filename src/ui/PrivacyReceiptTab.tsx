import type { JSX } from 'preact';
import { useState } from 'preact/hooks';
import { formatReceiptForCopy, type PrivacyReceipt } from '../pipeline/explain';

interface PrivacyReceiptTabProps {
  readonly receipt: PrivacyReceipt;
  readonly syncEnabled: boolean;
}

export function PrivacyReceiptTab({ receipt, syncEnabled }: PrivacyReceiptTabProps): JSX.Element {
  const [copied, setCopied] = useState(false);

  const handleCopy = (): void => {
    const text = formatReceiptForCopy(receipt);
    void navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => {
        setCopied(false);
      }, 2000);
    });
  };

  const isLocal = receipt.route === 'on_device';

  return (
    <div class="receipt-panel">
      <div class="receipt-header">
        <div>
          <h3 class="section-title">Privacy Receipt</h3>
          <p class="muted-text">
            Verifiable summary of what stayed local and what crossed the network. Contains zero raw
            PII.
          </p>
        </div>
        <button type="button" class="btn-secondary btn-sm" onClick={handleCopy}>
          {copied ? 'Copied!' : 'Copy receipt'}
        </button>
      </div>

      <div
        class={`data-flow ${isLocal ? 'data-flow-local' : 'data-flow-cloud'}`}
        aria-label="Data flow diagram"
      >
        <div class="flow-node">
          <span class="flow-title">Your Device</span>
          <span class="flow-sub">Raw document</span>
        </div>
        <span aria-hidden="true">→</span>
        <div class="flow-node">
          <span class="flow-title">{isLocal ? 'Local Redaction' : 'Redaction Gate'}</span>
          <span class="flow-sub">{String(receipt.stats.uniqueEntities)} masked</span>
        </div>
        <span aria-hidden="true">→</span>
        <div class={`flow-node ${isLocal ? 'flow-node-local' : 'flow-node-cloud'}`}>
          <span class="flow-title">{isLocal ? 'On-Device Nano' : 'Cloud Gemini'}</span>
          <span class="flow-sub">
            {isLocal ? '0 bytes left device' : `${String(receipt.bytesSent)} bytes redacted`}
          </span>
        </div>
      </div>

      <div class="metrics-grid">
        <div class="metric-card">
          <span class="metric-label">Status</span>
          <span class="metric-value">
            {receipt.status === 'failed' ? 'failed or timed out' : 'success'}
          </span>
        </div>
        <div class="metric-card">
          <span class="metric-label">Route / Backend</span>
          <span class="metric-value">
            {receipt.route} ({receipt.backend})
          </span>
        </div>
        <div class="metric-card">
          <span class="metric-label">Model</span>
          <span class="metric-value">{receipt.modelLabel}</span>
        </div>
        <div class="metric-card">
          <span class="metric-label">Latency</span>
          <span class="metric-value">{String(receipt.latencyMs)} ms</span>
        </div>
        <div class="metric-card">
          <span class="metric-label">Bytes Left Device</span>
          <span class="metric-value">{String(receipt.bytesSent)} B</span>
        </div>
      </div>

      {receipt.phaseTimingsMs && (
        <div class="receipt-block">
          <h4 class="subsection-title">Phase Timings (ms)</h4>
          <p class="muted-text">
            Prepare: <strong>{String(receipt.phaseTimingsMs.prepareMs)} ms</strong>
            {receipt.phaseTimingsMs.sessionCreateMs !== undefined && (
              <>
                {' '}
                · Session create:{' '}
                <strong>{String(receipt.phaseTimingsMs.sessionCreateMs)} ms</strong>
              </>
            )}
            {receipt.phaseTimingsMs.firstTokenMs !== undefined && (
              <>
                {' '}
                · First token:{' '}
                <strong>
                  {receipt.phaseTimingsMs.firstTokenMs === null
                    ? 'none'
                    : `${String(receipt.phaseTimingsMs.firstTokenMs)} ms`}
                </strong>
              </>
            )}
            {receipt.phaseTimingsMs.generationMs !== undefined && (
              <>
                {' '}
                · Generation: <strong>{String(receipt.phaseTimingsMs.generationMs)} ms</strong>
              </>
            )}{' '}
            · Summary: <strong>{String(receipt.phaseTimingsMs.summaryMs)} ms</strong> · Details:{' '}
            <strong>{String(receipt.phaseTimingsMs.detailsMs)} ms</strong>
          </p>
        </div>
      )}

      <div class="receipt-block">
        <h4 class="subsection-title">Routing Explanation</h4>
        <ul class="plain-list">
          {receipt.routingDecision.reasons.map((reason, idx) => (
            <li key={String(idx)}>{reason}</li>
          ))}
        </ul>
      </div>

      <div class="receipt-block">
        <h4 class="subsection-title">
          Masked Entities ({String(receipt.stats.totalOccurrences)} total)
        </h4>
        {receipt.entities.length === 0 ? (
          <p class="muted-text">No PII entities were detected.</p>
        ) : (
          <table class="receipt-table">
            <thead>
              <tr>
                <th>Entity Type</th>
                <th>Placeholder</th>
                <th>Occurrences</th>
              </tr>
            </thead>
            <tbody>
              {receipt.entities.map((e) => (
                <tr key={e.placeholder}>
                  <td>{e.type}</td>
                  <td>
                    <code>{e.placeholder}</code>
                  </td>
                  <td>{String(e.count)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div class="receipt-block">
        <h4 class="subsection-title">Payload Sent to Cloud</h4>
        {receipt.redactedPayloadSent === null ? (
          <p class="muted-text">None — 100% of inference ran locally on your device.</p>
        ) : (
          <pre class="consent-payload" tabIndex={0}>
            {receipt.redactedPayloadSent}
          </pre>
        )}
      </div>

      <div class="receipt-block">
        <h4 class="subsection-title">Config &amp; Storage Footer</h4>
        <p class="muted-text">
          Config source: <strong>{receipt.configSource}</strong> · Prompt version:{' '}
          <strong>{receipt.promptVersion}</strong> · Account sync:{' '}
          <strong>
            {syncEnabled
              ? 'ON (stores timestamp, documentType, placeholder-only explanation, entityCounts, route; never raw PII or vault)'
              : 'OFF (nothing stored remotely)'}
          </strong>
        </p>
      </div>
    </div>
  );
}
