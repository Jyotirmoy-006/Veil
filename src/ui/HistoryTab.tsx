import type { JSX } from 'preact';
import type { SyncedExplanationRecord } from '../firebase/sync';

interface HistoryTabProps {
  readonly syncEnabled: boolean;
  readonly neverLeaveDevice: boolean;
  readonly isOnline: boolean;
  readonly history: readonly SyncedExplanationRecord[];
  readonly loading: boolean;
  readonly syncError: string | null;
  readonly onToggleSync: (enabled: boolean) => void;
  readonly onOpenRecord: (record: SyncedExplanationRecord) => void;
  readonly onDeleteOne: (id: string) => void;
  readonly onDeleteAll: () => void;
}

export function HistoryTab(props: HistoryTabProps): JSX.Element {
  const {
    syncEnabled,
    neverLeaveDevice,
    isOnline,
    history,
    loading,
    syncError,
    onToggleSync,
    onOpenRecord,
    onDeleteOne,
    onDeleteAll,
  } = props;

  return (
    <div class="history-panel">
      <div class="receipt-block">
        <h3 class="section-title">Optional Encrypted-Account History</h3>
        <p class="muted-text">
          <strong>Stored when enabled:</strong> timestamp, document type, structured explanation
          with <code>[PLACEHOLDER]</code> tokens, entity counts, and route used.{' '}
          <strong>Never stored:</strong> raw document text, original PII, or your local vault.
        </p>

        <label class="toggle-label">
          <input
            type="checkbox"
            checked={syncEnabled}
            disabled={neverLeaveDevice || !isOnline}
            onChange={(e) => {
              onToggleSync(e.currentTarget.checked);
            }}
          />
          <span>Save explanations to my account (Anonymous Auth)</span>
        </label>

        {neverLeaveDevice && (
          <p class="muted-text">
            Disabled because <strong>Never leave this device</strong> is active.
          </p>
        )}
      </div>

      {syncError && (
        <div class="error-box" role="alert">
          <p>{syncError}</p>
        </div>
      )}

      {loading && <p class="muted-text">Loading saved explanations…</p>}

      {!loading && syncEnabled && history.length === 0 && (
        <p class="muted-text">No saved explanations yet.</p>
      )}

      {history.length > 0 && (
        <ul class="flag-list">
          {history.map((item) => (
            <li key={item.id} class="flag-item">
              <div class="receipt-header">
                <div>
                  <strong>{item.documentType}</strong>
                  <p class="muted-text">
                    {new Date(item.createdAtMs).toLocaleString()} · {item.route}
                  </p>
                </div>
                <div class="status-actions">
                  <button
                    type="button"
                    class="btn-secondary btn-sm"
                    onClick={() => {
                      onOpenRecord(item);
                    }}
                  >
                    Open
                  </button>
                  <button
                    type="button"
                    class="btn-ghost btn-sm"
                    onClick={() => {
                      onDeleteOne(item.id);
                    }}
                  >
                    Delete
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      {(syncEnabled || history.length > 0) && (
        <div class="receipt-block">
          <button type="button" class="btn-danger btn-sm" onClick={onDeleteAll}>
            Delete all my data
          </button>
        </div>
      )}
    </div>
  );
}
