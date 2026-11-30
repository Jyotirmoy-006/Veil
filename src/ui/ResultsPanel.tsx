import type { JSX } from 'preact';
import { useState } from 'preact/hooks';
import type { SyncedExplanationRecord } from '../firebase/sync';
import type { InferencePhase, PipelineOutput, PrivacyReceipt } from '../pipeline/explain';
import { rehydrate } from '../redaction';
import type { ResultTab } from '../state/store';
import { HistoryTab } from './HistoryTab';
import { PrivacyReceiptSummary } from './PrivacyReceiptSummary';
import { PrivacyReceiptTab } from './PrivacyReceiptTab';

interface ResultsPanelProps {
  readonly isGenerating: boolean;
  readonly inferencePhase: InferencePhase | null;
  readonly elapsedMs: number;
  readonly streamingText: string;
  readonly errorMessage: string | null;
  readonly result: PipelineOutput | null;
  readonly failureReceipt?: PrivacyReceipt | null;
  readonly vault: ReadonlyMap<string, string>;
  readonly showRealValues: boolean;
  readonly activeTab: ResultTab;
  readonly onToggleRealValues: () => void;
  readonly onSelectTab: (tab: ResultTab) => void;
  readonly onCancelRun: () => void;
  readonly onRetryRun: () => void;
  readonly onRequestCloudDetails: () => void;
  readonly onTruncateAndRetry?: () => void;
  readonly onTryShorterExcerpt?: () => void;
  readonly canTruncate?: boolean;
  readonly syncEnabled: boolean;
  readonly neverLeaveDevice: boolean;
  readonly isOnline: boolean;
  readonly history: readonly SyncedExplanationRecord[];
  readonly historyLoading: boolean;
  readonly syncError: string | null;
  readonly onToggleSync: (enabled: boolean) => void;
  readonly onOpenHistoryRecord: (record: SyncedExplanationRecord) => void;
  readonly onDeleteHistoryOne: (id: string) => void;
  readonly onDeleteAllHistory: () => void;
}

export function ResultsPanel(props: ResultsPanelProps): JSX.Element {
  const {
    isGenerating,
    streamingText,
    errorMessage,
    result,
    vault,
    showRealValues,
    activeTab,
    onToggleRealValues,
    onSelectTab,
    onTruncateAndRetry,
    canTruncate,
  } = props;

  const displayText = (text: string): string =>
    showRealValues && vault.size > 0 ? rehydrate(text, vault) : text;

  const [copiedSummary, setCopiedSummary] = useState(false);
  const [copiedQuestions, setCopiedQuestions] = useState(false);

  const handleCopyExplanation = (): void => {
    if (!result) {
      return;
    }
    const lines = [
      displayText(result.explanation.documentType),
      '',
      displayText(result.explanation.plainSummary),
      '',
      ...result.explanation.keyPoints.map((p) => `- ${displayText(p)}`),
    ].join('\n');
    void navigator.clipboard.writeText(lines).then(() => {
      setCopiedSummary(true);
      setTimeout(() => {
        setCopiedSummary(false);
      }, 2000);
    });
  };

  const handleCopyQuestions = (): void => {
    if (!result || result.explanation.questionsToAsk.length === 0) {
      return;
    }
    const lines = result.explanation.questionsToAsk.map((q) => `- ${displayText(q)}`).join('\n');
    void navigator.clipboard.writeText(lines).then(() => {
      setCopiedQuestions(true);
      setTimeout(() => {
        setCopiedQuestions(false);
      }, 2000);
    });
  };

  const isMedical =
    result?.explanation.documentType.toLowerCase().includes('lab') ||
    result?.explanation.documentType.toLowerCase().includes('medical') ||
    result?.explanation.documentType.toLowerCase().includes('health');

  const activeReceipt =
    result?.receipt ?? (!isGenerating && errorMessage ? (props.failureReceipt ?? null) : null);

  return (
    <section id="results-section" class="card results-card" aria-label="Explanation results">
      <div class="results-header-row">
        <h2 class="card-heading">Results</h2>
        {result && (
          <div class="status-actions">
            <button type="button" class="btn-ghost btn-sm" onClick={handleCopyExplanation}>
              {copiedSummary ? 'Copied!' : 'Copy'}
            </button>
            <button
              type="button"
              class="btn-ghost btn-sm"
              onClick={() => {
                window.print();
              }}
            >
              Print
            </button>
            {vault.size > 0 && (
              <button
                type="button"
                class="btn-secondary btn-sm"
                onClick={onToggleRealValues}
                aria-pressed={showRealValues}
              >
                {showRealValues ? 'Hide values' : 'Show real values'}
              </button>
            )}
          </div>
        )}
      </div>

      <div class="tabs" role="tablist" aria-label="Result sections">
        {(
          [
            ['explanation', 'Explanation'],
            ['redFlags', 'Red flags'],
            ['questions', 'Questions to ask'],
            ['receipt', 'Privacy receipt'],
            ['history', 'History'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={activeTab === id}
            class={`tab-btn ${activeTab === id ? 'tab-active' : ''}`}
            onClick={() => {
              onSelectTab(id);
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {activeReceipt && !isGenerating && (
        <PrivacyReceiptSummary
          receipt={activeReceipt}
          onViewFullReceipt={() => {
            onSelectTab('receipt');
          }}
        />
      )}

      {isGenerating && (
        <div class="loading-state" aria-live="polite">
          <div class="receipt-header">
            <span class="pill pill-downloading">
              {props.inferencePhase ?? 'preparing model'} · {(props.elapsedMs / 1000).toFixed(1)}s
            </span>
            <button type="button" class="btn-secondary btn-sm" onClick={props.onCancelRun}>
              Cancel
            </button>
          </div>
          <div class="skeleton-line skeleton-lg" />
          <div class="skeleton-line skeleton-md" />
          <div class="skeleton-line skeleton-sm" />
          {streamingText.length > 0 && <pre class="streaming-preview">{streamingText}</pre>}
        </div>
      )}

      {!isGenerating && errorMessage && (
        <div class="error-box" role="alert">
          <p>{errorMessage}</p>
          <div class="status-actions">
            {!props.neverLeaveDevice &&
              props.isOnline &&
              props.failureReceipt?.route === 'on_device' && (
                <button
                  type="button"
                  class="btn-primary btn-sm"
                  onClick={props.onRequestCloudDetails}
                >
                  Taking too long on this device. Continue in the cloud on redacted text?
                </button>
              )}
            <button type="button" class="btn-secondary btn-sm" onClick={props.onRetryRun}>
              Retry
            </button>
            {props.neverLeaveDevice &&
              props.failureReceipt?.route === 'on_device' &&
              props.onTryShorterExcerpt && (
                <button
                  type="button"
                  class="btn-secondary btn-sm"
                  onClick={props.onTryShorterExcerpt}
                >
                  Try a shorter excerpt
                </button>
              )}
            {canTruncate && onTruncateAndRetry && (
              <button type="button" class="btn-secondary btn-sm" onClick={onTruncateAndRetry}>
                Truncate to 6,000 chars &amp; run locally
              </button>
            )}
          </div>
        </div>
      )}

      {!isGenerating && errorMessage && !result && activeReceipt && activeTab === 'receipt' && (
        <div class="tab-content" role="tabpanel">
          <PrivacyReceiptTab receipt={activeReceipt} syncEnabled={props.syncEnabled} />
        </div>
      )}

      {!isGenerating && !errorMessage && !result && activeTab !== 'history' && (
        <div id="how-it-works" class="empty-state">
          <svg width="180" height="84" viewBox="0 0 180 84" fill="none" aria-hidden="true">
            <rect
              x="10"
              y="16"
              width="44"
              height="52"
              rx="8"
              fill="#E4ECD9"
              stroke="#1F5D3A"
              stroke-width="2"
            />
            <path
              d="M20 30H44M20 40H38M20 50H34"
              stroke="#1F5D3A"
              stroke-width="2"
              stroke-linecap="round"
            />
            <path
              d="M66 42H80"
              stroke="#53655A"
              stroke-width="2"
              stroke-linecap="round"
              stroke-dasharray="3 3"
            />
            <rect
              x="84"
              y="12"
              width="12"
              height="60"
              rx="6"
              fill="#FBEFD2"
              stroke="#C9A227"
              stroke-width="2"
            />
            <path
              d="M100 42H114"
              stroke="#53655A"
              stroke-width="2"
              stroke-linecap="round"
              stroke-dasharray="3 3"
            />
            <path
              d="M142 14L164 23V39C164 52 154.5 63.2 142 68C129.5 63.2 120 52 120 39V23L142 14Z"
              fill="#1F5D3A"
            />
            <path
              d="M133 41L139 47L151 35"
              stroke="#FBF8EE"
              stroke-width="2.5"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>

          <ol class="empty-steps">
            <li class="empty-step">
              <span class="step-num" aria-hidden="true">
                1
              </span>
              <div>
                <strong>Redact on your device</strong>
                <p class="muted-text">
                  Aadhaar, PAN, cards, phones &amp; names are masked in your browser first.
                </p>
              </div>
            </li>
            <li class="empty-step">
              <span class="step-num" aria-hidden="true">
                2
              </span>
              <div>
                <strong>Ask the model</strong>
                <p class="muted-text">
                  Runs locally on Chrome Gemini Nano, or in cloud only after your explicit consent.
                </p>
              </div>
            </li>
            <li class="empty-step">
              <span class="step-num" aria-hidden="true">
                3
              </span>
              <div>
                <strong>See what left</strong>
                <p class="muted-text">
                  Every run generates a verifiable Privacy Receipt showing exact bytes and entities.
                </p>
              </div>
            </li>
          </ol>
        </div>
      )}

      {!isGenerating && activeTab === 'history' && (
        <div class="tab-content" role="tabpanel">
          <HistoryTab
            syncEnabled={props.syncEnabled}
            neverLeaveDevice={props.neverLeaveDevice}
            isOnline={props.isOnline}
            history={props.history}
            loading={props.historyLoading}
            syncError={props.syncError}
            onToggleSync={props.onToggleSync}
            onOpenRecord={props.onOpenHistoryRecord}
            onDeleteOne={props.onDeleteHistoryOne}
            onDeleteAll={props.onDeleteAllHistory}
          />
        </div>
      )}

      {!isGenerating && !errorMessage && result && activeTab !== 'history' && (
        <div class="tab-content" role="tabpanel">
          {result.receipt.detailsUnavailable && activeTab !== 'receipt' && (
            <div class="medical-note" role="status">
              <p>
                Detailed structured analysis was not available on this device for this run (summary
                kept below).
              </p>
              {!props.neverLeaveDevice ? (
                <button
                  type="button"
                  class="btn-secondary btn-sm"
                  onClick={props.onRequestCloudDetails}
                >
                  Get the detailed analysis in the cloud on redacted text?
                </button>
              ) : (
                onTruncateAndRetry && (
                  <button type="button" class="btn-secondary btn-sm" onClick={onTruncateAndRetry}>
                    Retry with a shorter excerpt
                  </button>
                )
              )}
            </div>
          )}

          {activeTab === 'explanation' && (
            <div class="explanation-view">
              <div class="summary-card">
                <div class="doc-type-row">
                  <span class="badge">{displayText(result.explanation.documentType)}</span>
                  <span class="pill pill-available">✓ Complete</span>
                  {result.receipt.degraded && (
                    <span class="pill pill-downloading">Plain-text fallback</span>
                  )}
                </div>
                <p class="summary-text">{displayText(result.explanation.plainSummary)}</p>
              </div>

              {result.explanation.keyPoints.length > 0 && (
                <div>
                  <h3 class="subsection-title">Key Points</h3>
                  <ul class="plain-list">
                    {result.explanation.keyPoints.map((pt, i) => (
                      <li key={String(i)}>{displayText(pt)}</li>
                    ))}
                  </ul>
                </div>
              )}

              {result.explanation.glossary.length > 0 && (
                <div>
                  <h3 class="subsection-title">Glossary</h3>
                  <dl class="glossary-list">
                    {result.explanation.glossary.map((g, i) => (
                      <div key={String(i)} class="glossary-item">
                        <dt>{displayText(g.term)}</dt>
                        <dd>{displayText(g.meaning)}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              )}

              <div>
                <h3 class="subsection-title">Limitations</h3>
                <ul class="plain-list muted-text">
                  {result.explanation.limitations.map((lim, i) => (
                    <li key={String(i)}>{displayText(lim)}</li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          {activeTab === 'redFlags' && (
            <div class="redflags-view">
              {result.receipt.detailsUnavailable ? (
                <p class="muted-text">Red flags are not available on this device for this run.</p>
              ) : result.explanation.redFlags.length === 0 ? (
                <p class="muted-text">No specific red flags highlighted in this document.</p>
              ) : (
                <ul class="flag-list">
                  {result.explanation.redFlags.map((flag, i) => (
                    <li key={String(i)} class={`flag-item flag-${flag.severity}`}>
                      <div class="flag-head">
                        <span class={`severity-badge severity-${flag.severity}`}>
                          <span aria-hidden="true">
                            {flag.severity === 'high'
                              ? '▲'
                              : flag.severity === 'medium'
                                ? '◆'
                                : '●'}
                          </span>
                          <span>{flag.severity}</span>
                        </span>
                        <strong>{displayText(flag.text)}</strong>
                      </div>
                      <p class="muted-text">{displayText(flag.why)}</p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {activeTab === 'questions' && (
            <div class="questions-view">
              {result.receipt.detailsUnavailable ? (
                <p class="muted-text">
                  Questions to ask are not available on this device for this run.
                </p>
              ) : (
                <>
                  {isMedical && (
                    <p class="medical-note">
                      Medical document detected — review these{' '}
                      <strong>questions to ask your doctor</strong>:
                    </p>
                  )}
                  {result.explanation.questionsToAsk.length > 0 && (
                    <div class="receipt-header">
                      <h3 class="subsection-title">Checklist</h3>
                      <button
                        type="button"
                        class="btn-secondary btn-sm"
                        onClick={handleCopyQuestions}
                      >
                        {copiedQuestions ? 'Copied!' : 'Copy questions'}
                      </button>
                    </div>
                  )}
                  {result.explanation.questionsToAsk.length === 0 ? (
                    <p class="muted-text">No follow-up questions generated.</p>
                  ) : (
                    <ul class="plain-list">
                      {result.explanation.questionsToAsk.map((q, i) => (
                        <li key={String(i)}>{displayText(q)}</li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </div>
          )}

          {activeTab === 'receipt' && (
            <PrivacyReceiptTab receipt={result.receipt} syncEnabled={props.syncEnabled} />
          )}
        </div>
      )}

      <div class="safety-banner" role="note">
        Explains documents, does not give medical, legal or financial advice.
      </div>
    </section>
  );
}
