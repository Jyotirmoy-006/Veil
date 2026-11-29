import type { JSX } from 'preact';
import type { NanoAvailabilityState } from '../lib/types';

interface StatusBarProps {
  readonly nanoState: NanoAvailabilityState;
  readonly downloadProgress: number | null;
  readonly isOnline: boolean;
  readonly neverLeaveDevice: boolean;
  readonly onDownloadNano: () => void;
  readonly onToggleNeverLeave: (enabled: boolean) => void;
  readonly onClearSession: () => void;
}

function nanoChipInfo(
  state: NanoAvailabilityState,
  progress: number | null,
): { label: string; className: string; tooltip: string } {
  if (progress !== null) {
    return {
      label: `Downloading ${String(Math.round(progress * 100))}%`,
      className: 'pill-downloading',
      tooltip: 'Gemini Nano is downloading to your browser.',
    };
  }
  switch (state) {
    case 'available':
      return {
        label: 'Nano: Available',
        className: 'pill-available',
        tooltip: 'Chrome Gemini Nano is ready for 100% local inference.',
      };
    case 'downloading':
      return {
        label: 'Nano: Downloadable',
        className: 'pill-downloadable',
        tooltip: 'Hardware supported. Click Download Nano to fetch the on-device model.',
      };
    case 'unavailable':
      return {
        label: 'Nano: Unavailable',
        className: 'pill-unavailable',
        tooltip:
          'On-device Gemini Nano requires Chrome Desktop 139+ with Prompt API enabled and sufficient disk/RAM.',
      };
  }
}

export function StatusBar(props: StatusBarProps): JSX.Element {
  const {
    nanoState,
    downloadProgress,
    isOnline,
    neverLeaveDevice,
    onDownloadNano,
    onToggleNeverLeave,
    onClearSession,
  } = props;

  const chip = nanoChipInfo(nanoState, downloadProgress);

  return (
    <section class="privacy-strip" aria-label="Privacy and model status">
      <div class="strip-left" role="status" aria-live="polite">
        <span class={`pill ${chip.className}`} title={chip.tooltip}>
          <span>{chip.label}</span>
          {downloadProgress !== null && (
            <span class="nano-progress-track" aria-hidden="true">
              <span class="nano-progress-fill" />
            </span>
          )}
        </span>

        {nanoState === 'downloading' && downloadProgress === null && (
          <button type="button" class="btn-secondary btn-sm" onClick={onDownloadNano}>
            Download Nano
          </button>
        )}

        <span class={`pill ${isOnline ? 'pill-online' : 'pill-offline'}`}>
          {isOnline ? 'Online' : 'Offline'}
        </span>

        <span class={`pill ${neverLeaveDevice ? 'pill-strict' : 'pill-hybrid'}`}>
          {neverLeaveDevice ? 'Strict Local Only' : 'Hybrid Mode'}
        </span>
      </div>

      <div class="strip-right">
        <button
          type="button"
          role="switch"
          aria-checked={neverLeaveDevice}
          class="switch-control"
          onClick={() => {
            onToggleNeverLeave(!neverLeaveDevice);
          }}
        >
          <span
            class={`switch-track ${neverLeaveDevice ? 'switch-track-on' : ''}`}
            aria-hidden="true"
          >
            <span class="switch-thumb" />
          </span>
          <span>Keep everything on this device</span>
        </button>

        <button type="button" class="btn-ghost btn-sm" onClick={onClearSession}>
          Clear session
        </button>
      </div>
    </section>
  );
}
