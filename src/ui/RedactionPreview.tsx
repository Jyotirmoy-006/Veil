import type { JSX } from 'preact';
import type { PreparedRedaction } from '../pipeline/explain';

interface RedactionPreviewProps {
  readonly rawText: string;
  readonly prepared: PreparedRedaction;
  readonly unredactedPlaceholders: ReadonlySet<string>;
  readonly onTogglePlaceholder: (placeholder: string) => void;
}

interface TextSegment {
  readonly text: string;
  readonly placeholder: string | null;
}

function buildHighlightedSegments(
  rawText: string,
  vault: ReadonlyMap<string, string>,
  unredacted: ReadonlySet<string>,
): TextSegment[] {
  const needles: Array<{ original: string; placeholder: string }> = [];
  for (const [placeholder, original] of vault.entries()) {
    if (!unredacted.has(placeholder) && original.length > 0) {
      needles.push({ original, placeholder });
    }
  }

  if (needles.length === 0) {
    return [{ text: rawText, placeholder: null }];
  }

  needles.sort((a, b) => b.original.length - a.original.length);
  const segments: TextSegment[] = [];
  let i = 0;
  let plainStart = 0;

  while (i < rawText.length) {
    let matched: { original: string; placeholder: string } | null = null;
    for (const needle of needles) {
      if (rawText.startsWith(needle.original, i)) {
        matched = needle;
        break;
      }
    }

    if (matched) {
      if (i > plainStart) {
        segments.push({ text: rawText.slice(plainStart, i), placeholder: null });
      }
      segments.push({ text: matched.original, placeholder: matched.placeholder });
      i += matched.original.length;
      plainStart = i;
    } else {
      i += 1;
    }
  }

  if (plainStart < rawText.length) {
    segments.push({ text: rawText.slice(plainStart), placeholder: null });
  }

  return segments;
}

export function RedactionPreview(props: RedactionPreviewProps): JSX.Element {
  const { rawText, prepared, unredactedPlaceholders, onTogglePlaceholder } = props;
  const segments = buildHighlightedSegments(
    rawText,
    prepared.baseResult.vault,
    unredactedPlaceholders,
  );
  const typeEntries = Object.entries(prepared.stats.byType);

  return (
    <div class="redaction-preview" aria-label="Local redaction preview">
      <div class="preview-header">
        <div>
          <h3 class="section-title">Local Redaction Preview</h3>
          <p class="muted-text">
            {String(prepared.stats.uniqueEntities)} active redacted item(s) (
            {String(prepared.stats.totalOccurrences)} total occurrences). Click any chip to
            un-redact a false positive.
          </p>
        </div>
        <div class="type-counts">
          {typeEntries.map(([type, count]) => (
            <span key={type} class="count-badge">
              {type}: {String(count)}
            </span>
          ))}
        </div>
      </div>

      {prepared.baseResult.entities.length > 0 && (
        <div class="entity-chips" role="group" aria-label="Detected entities">
          {prepared.baseResult.entities.map((entity) => {
            const isUnredacted = unredactedPlaceholders.has(entity.placeholder);
            return (
              <button
                key={entity.placeholder}
                type="button"
                class={`entity-chip ${isUnredacted ? 'entity-chip-off' : ''}`}
                onClick={() => {
                  onTogglePlaceholder(entity.placeholder);
                }}
                aria-pressed={!isUnredacted}
                title={
                  isUnredacted
                    ? 'Click to re-enable redaction for this item'
                    : 'Click to un-redact false positive'
                }
              >
                <span>{entity.placeholder}</span>
                <span class="chip-count">×{String(entity.count)}</span>
                <span class="chip-action">{isUnredacted ? 'Restored' : 'Redacted'}</span>
              </button>
            );
          })}
        </div>
      )}

      <div class="side-by-side">
        <div class="preview-pane">
          <div class="pane-label">Original (stays on device)</div>
          <div
            class="preview-box"
            tabIndex={0}
            role="region"
            aria-label="Original document with PII highlighted"
          >
            {segments.map((seg, idx) =>
              seg.placeholder ? (
                <mark
                  key={`${seg.placeholder}-${String(idx)}`}
                  class="pii-mark"
                  title={seg.placeholder}
                >
                  {seg.text}
                </mark>
              ) : (
                <span key={String(idx)}>{seg.text}</span>
              ),
            )}
          </div>
        </div>

        <div class="preview-pane">
          <div class="pane-label">Redacted (eligible for model)</div>
          <div
            class="preview-box preview-box-redacted"
            tabIndex={0}
            role="region"
            aria-label="Redacted document text"
          >
            {prepared.effectiveText}
          </div>
        </div>
      </div>
    </div>
  );
}
