import { useEffect, useState } from 'preact/hooks';
import type { RoutingDecision } from '../ai/routing';
import { getDefaultRemoteConfig, type VeilRemoteConfig } from '../firebase/remoteConfig';
import type { SyncedExplanationRecord } from '../firebase/sync';
import type { NanoAvailabilityState } from '../lib/types';
import type {
  InferencePhase,
  PipelineOutput,
  PreparedRedaction,
  PrivacyReceipt,
} from '../pipeline/explain';

export type ThemePreference = 'light' | 'dark' | 'system';
export type ResultTab = 'explanation' | 'redFlags' | 'questions' | 'receipt' | 'history';

const THEME_STORAGE_KEY = 'veil-theme';

function loadSavedTheme(): ThemePreference {
  if (typeof window === 'undefined') {
    return 'light';
  }
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark' || saved === 'system') {
      return saved;
    }
  } catch {
    // Ignore storage access errors.
  }
  return 'light';
}

export function persistThemePreference(theme: ThemePreference): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage access errors.
  }
}

export interface VeilState {
  readonly rawText: string;
  readonly prepared: PreparedRedaction | null;
  readonly unredactedPlaceholders: ReadonlySet<string>;
  readonly redactionError: string | null;
  readonly nanoState: NanoAvailabilityState;
  readonly nanoDownloadProgress: number | null;
  readonly isOnline: boolean;
  readonly neverLeaveDevice: boolean;
  readonly theme: ThemePreference;
  readonly pendingConsentDecision: RoutingDecision | null;
  readonly isGenerating: boolean;
  readonly inferencePhase: InferencePhase | null;
  readonly elapsedMs: number;
  readonly streamingText: string;
  readonly result: PipelineOutput | null;
  readonly failureReceipt: PrivacyReceipt | null;
  readonly errorMessage: string | null;
  readonly showRealValues: boolean;
  readonly activeTab: ResultTab;
  readonly appCheckStatus: 'active' | 'debug' | 'unconfigured' | 'error';
  readonly remoteConfig: VeilRemoteConfig;
  readonly syncEnabled: boolean;
  readonly syncUid: string | null;
  readonly history: readonly SyncedExplanationRecord[];
  readonly historyLoading: boolean;
  readonly syncError: string | null;
}

const INITIAL_STATE: VeilState = {
  rawText: '',
  prepared: null,
  unredactedPlaceholders: new Set<string>(),
  redactionError: null,
  nanoState: 'unavailable',
  nanoDownloadProgress: null,
  isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
  neverLeaveDevice: false,
  theme: loadSavedTheme(),
  pendingConsentDecision: null,
  isGenerating: false,
  inferencePhase: null,
  elapsedMs: 0,
  streamingText: '',
  result: null,
  failureReceipt: null,
  errorMessage: null,
  showRealValues: true,
  activeTab: 'explanation',
  appCheckStatus: 'unconfigured',
  remoteConfig: getDefaultRemoteConfig(),
  syncEnabled: false,
  syncUid: null,
  history: [],
  historyLoading: false,
  syncError: null,
};

let currentState: VeilState = INITIAL_STATE;
const listeners = new Set<() => void>();

export function getVeilState(): VeilState {
  return currentState;
}

export function setVeilState(updater: Partial<VeilState> | ((prev: VeilState) => VeilState)): void {
  currentState =
    typeof updater === 'function' ? updater(currentState) : { ...currentState, ...updater };
  for (const listener of listeners) {
    listener();
  }
}

export function clearVeilSession(): void {
  setVeilState((prev) => ({
    ...INITIAL_STATE,
    nanoState: prev.nanoState,
    isOnline: prev.isOnline,
    neverLeaveDevice: prev.neverLeaveDevice,
    theme: prev.theme,
    appCheckStatus: prev.appCheckStatus,
    remoteConfig: prev.remoteConfig,
  }));
}

export function useVeilStore(): VeilState {
  const [snapshot, setSnapshot] = useState<VeilState>(currentState);

  useEffect(() => {
    const onChange = (): void => {
      setSnapshot(currentState);
    };
    listeners.add(onChange);
    return () => {
      listeners.delete(onChange);
    };
  }, []);

  return snapshot;
}
