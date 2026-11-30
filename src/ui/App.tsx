import type { FirebaseApp } from 'firebase/app';
import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import {
  destroyWarmSession,
  FirebaseAIClient,
  grantCloudConsent,
  warmUpOnDeviceSession,
  type AIClient,
  type CloudConsentToken,
} from '../ai/client';
import { WatchdogError } from '../ai/watchdog';
import { checkNanoAvailability } from '../ai/hybrid';
import { decideRoute, type RoutingDecision } from '../ai/routing';
import { initFirebase } from '../firebase/app';
import { loadRemoteConfig } from '../firebase/remoteConfig';
import {
  buildSyncedPayload,
  deleteAllUserData,
  deleteExplanationRecord,
  ensureAnonymousUser,
  listExplanationRecords,
  saveExplanationRecord,
  type SyncedExplanationRecord,
} from '../firebase/sync';
import { extractTextFromPdf, PdfExtractionError } from '../lib/pdf';
import { SAMPLE_DOCUMENTS } from '../lib/samples';
import {
  buildFailureReceipt,
  prepareRedaction,
  runExplanationPipeline,
  type PhaseTimingsMs,
} from '../pipeline/explain';
import { MAX_INPUT_LENGTH, RedactionError, summarizePrivacyStats } from '../redaction';
import {
  clearVeilSession,
  getVeilState,
  persistThemePreference,
  setVeilState,
  useVeilStore,
  type ThemePreference,
} from '../state/store';
import { ConsentModal } from './ConsentModal';
import { DebugSmokeTest } from './DebugSmokeTest';
import { RedactionPreview } from './RedactionPreview';
import { ResultsPanel } from './ResultsPanel';
import { StatusBar } from './StatusBar';

const THEME_ORDER: readonly ThemePreference[] = ['light', 'dark', 'system'];

const SAMPLE_SHORT_LABELS: Record<'lab' | 'loan' | 'rental', string> = {
  lab: 'Lab report',
  loan: 'Loan agreement',
  rental: 'Rental agreement',
};

export function App(): JSX.Element {
  const [isDebugRoute, setIsDebugRoute] = useState(
    import.meta.env.DEV && typeof window !== 'undefined' && window.location.hash === '#/debug',
  );
  const state = useVeilStore();
  const firebaseAppRef = useRef<FirebaseApp | null>(null);
  const aiClientRef = useRef<AIClient | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const activeRunIdRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);
  const [lastBlockedDecision, setLastBlockedDecision] = useState<RoutingDecision | null>(null);
  const [activeSampleId, setActiveSampleId] = useState<'lab' | 'loan' | 'rental' | null>(null);

  useEffect(() => {
    const onHash = (): void => {
      setIsDebugRoute(import.meta.env.DEV && window.location.hash === '#/debug');
    };
    window.addEventListener('hashchange', onHash);
    return () => {
      window.removeEventListener('hashchange', onHash);
    };
  }, []);

  useEffect(() => {
    try {
      const services = initFirebase();
      firebaseAppRef.current = services.app;
      aiClientRef.current = new FirebaseAIClient(services.app);
      setVeilState({ appCheckStatus: services.appCheckStatus });
      void loadRemoteConfig(services.app).then((remoteConfig) => {
        if (firebaseAppRef.current) {
          aiClientRef.current = new FirebaseAIClient(
            firebaseAppRef.current,
            remoteConfig.cloudModel,
          );
        }
        setVeilState({ remoteConfig });
      });
    } catch {
      setVeilState({ appCheckStatus: 'error' });
    }

    void checkNanoAvailability().then((nanoState) => {
      setVeilState({ nanoState });
      if (nanoState === 'available') {
        warmUpOnDeviceSession();
      }
    });

    const onOnline = (): void => {
      setVeilState({ isOnline: true });
    };
    const onOffline = (): void => {
      setVeilState({ isOnline: false });
    };
    const onUnload = (): void => {
      abortControllerRef.current?.abort();
      destroyWarmSession();
      clearVeilSession();
    };

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('beforeunload', onUnload);

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('beforeunload', onUnload);
    };
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', state.theme);
    persistThemePreference(state.theme);
  }, [state.theme]);

  if (import.meta.env.DEV && isDebugRoute) {
    return <DebugSmokeTest />;
  }

  const updateDocumentText = (text: string, unredacted = new Set<string>()): void => {
    try {
      const prepared = text.trim().length > 0 ? prepareRedaction(text, unredacted) : null;
      setVeilState({
        rawText: text,
        prepared,
        unredactedPlaceholders: unredacted,
        redactionError: null,
        failureReceipt: null,
        errorMessage: null,
      });
      setLastBlockedDecision(null);
    } catch (err) {
      setVeilState({
        rawText: text,
        prepared: null,
        redactionError:
          err instanceof RedactionError ? err.message : 'Could not process document text.',
      });
    }
  };

  const handleTogglePlaceholder = (placeholder: string): void => {
    const next = new Set(state.unredactedPlaceholders);
    if (next.has(placeholder)) {
      next.delete(placeholder);
    } else {
      next.add(placeholder);
    }
    updateDocumentText(state.rawText, next);
  };

  const handlePdfUpload = (e: Event): void => {
    const target = e.currentTarget;
    const file = target instanceof HTMLInputElement ? target.files?.[0] : undefined;
    if (!file) {
      return;
    }
    setActiveSampleId(null);
    void extractTextFromPdf(file)
      .then((extracted) => {
        updateDocumentText(extracted);
      })
      .catch((err: unknown) => {
        setVeilState({
          errorMessage:
            err instanceof PdfExtractionError ? err.message : 'Failed to extract text from PDF.',
        });
      })
      .finally(() => {
        if (fileInputRef.current) {
          fileInputRef.current.value = '';
        }
      });
  };

  const handleDownloadNano = (): void => {
    const client = aiClientRef.current;
    if (!client) {
      return;
    }
    setVeilState({ nanoDownloadProgress: 0 });
    void client
      .initializeOnDevice((progress) => {
        setVeilState({ nanoDownloadProgress: progress });
      })
      .then(() => client.checkAvailability())
      .then((nanoState) => {
        setVeilState({ nanoState, nanoDownloadProgress: null });
      })
      .catch(() => {
        setVeilState({ nanoDownloadProgress: null });
      });
  };

  const cancelInFlightRun = (userInitiated: boolean): void => {
    activeRunIdRef.current += 1;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    if (userInitiated) {
      setVeilState({
        isGenerating: false,
        inferencePhase: null,
        streamingText: '',
        errorMessage: 'Run cancelled.',
      });
    }
  };

  const executePipeline = async (
    decision: RoutingDecision,
    consentToken?: CloudConsentToken,
  ): Promise<void> => {
    const current = getVeilState();
    const client = aiClientRef.current;
    if (!current.prepared || !client) {
      setVeilState({
        errorMessage: 'AI client is not initialized. Check your Firebase environment variables.',
      });
      return;
    }

    abortControllerRef.current?.abort();
    const runId = activeRunIdRef.current + 1;
    activeRunIdRef.current = runId;
    const controller = new AbortController();
    abortControllerRef.current = controller;

    const runStart = performance.now();
    const firstTokenTimeoutMs = current.remoteConfig.firstTokenTimeoutMs;
    const stepTimeoutMs = current.remoteConfig.stepTimeoutMs;
    let latestTimings: PhaseTimingsMs | undefined;

    setVeilState({
      isGenerating: true,
      inferencePhase: 'preparing model',
      elapsedMs: 0,
      streamingText: '',
      result: null,
      failureReceipt: null,
      errorMessage: null,
      pendingConsentDecision: null,
    });

    const elapsedTimer = setInterval(() => {
      if (activeRunIdRef.current === runId) {
        setVeilState({ elapsedMs: Math.round(performance.now() - runStart) });
      }
    }, 200);

    // Hard UI watchdog: never remain in generating state longer than 2 steps + 10s
    const uiWatchdogTimer = setTimeout(
      () => {
        if (activeRunIdRef.current === runId) {
          controller.abort();
          activeRunIdRef.current += 1;
          setVeilState({
            isGenerating: false,
            inferencePhase: null,
            streamingText: '',
            failureReceipt: current.prepared
              ? buildFailureReceipt({
                  prepared: current.prepared,
                  routingDecision: decision,
                  configSource: current.remoteConfig.source,
                  promptVersion: current.remoteConfig.promptVersion,
                  latencyMs: Math.round(performance.now() - runStart),
                  phaseTimingsMs: latestTimings,
                  cloudModelName: current.remoteConfig.cloudModel,
                })
              : null,
            errorMessage: 'Inference timed out. You can retry or switch to cloud on redacted text.',
          });
        }
      },
      stepTimeoutMs * 2 + 10_000,
    );

    try {
      const output = await runExplanationPipeline({
        prepared: current.prepared,
        routingDecision: decision,
        aiClient: client,
        consentToken,
        signal: controller.signal,
        firstTokenTimeoutMs,
        stepTimeoutMs,
        cloudModelName: current.remoteConfig.cloudModel,
        configSource: current.remoteConfig.source,
        promptVersion: current.remoteConfig.promptVersion,
        onPhaseChange: (phase) => {
          if (activeRunIdRef.current === runId) {
            setVeilState({ inferencePhase: phase });
          }
        },
        onStreamChunk: (accumulated) => {
          if (activeRunIdRef.current === runId) {
            setVeilState({ streamingText: accumulated });
          }
        },
        onTimings: (timings) => {
          if (activeRunIdRef.current === runId) {
            latestTimings = timings;
          }
        },
      });

      if (activeRunIdRef.current !== runId) {
        return;
      }

      setVeilState({
        result: output,
        isGenerating: false,
        inferencePhase: null,
        streamingText: '',
        activeTab: 'explanation',
      });

      if (
        current.syncEnabled &&
        !current.neverLeaveDevice &&
        current.syncUid &&
        firebaseAppRef.current
      ) {
        const app = firebaseAppRef.current;
        const uid = current.syncUid;
        void saveExplanationRecord(app, uid, buildSyncedPayload(output.explanation, output.receipt))
          .then(() => listExplanationRecords(app, uid))
          .then((history) => {
            setVeilState({ history, syncError: null });
          })
          .catch(() => {
            setVeilState({ syncError: 'Could not sync explanation to your account.' });
          });
      }
    } catch (err) {
      if (activeRunIdRef.current !== runId) {
        return;
      }
      const message =
        err instanceof WatchdogError && err.kind === 'CANCELLED'
          ? 'Run cancelled.'
          : err instanceof Error
            ? err.message
            : 'Explanation generation failed. Please try again.';
      setVeilState({
        isGenerating: false,
        inferencePhase: null,
        streamingText: '',
        result: null,
        failureReceipt: buildFailureReceipt({
          prepared: current.prepared,
          routingDecision: decision,
          configSource: current.remoteConfig.source,
          promptVersion: current.remoteConfig.promptVersion,
          latencyMs: Math.round(performance.now() - runStart),
          phaseTimingsMs: latestTimings,
          cloudModelName: current.remoteConfig.cloudModel,
        }),
        errorMessage: message,
      });
    } finally {
      clearInterval(elapsedTimer);
      clearTimeout(uiWatchdogTimer);
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
    }
  };

  const handleExplainClick = (): void => {
    if (!state.prepared) {
      return;
    }

    const decision = decideRoute({
      redactedLength: state.prepared.effectiveText.length,
      nanoState: state.nanoState,
      neverLeaveDevice: state.neverLeaveDevice,
      isOnline: state.isOnline,
      cloudEnabled: state.remoteConfig.cloudEnabled,
      thresholds: {
        maxOnDeviceChars: state.remoteConfig.maxOnDeviceChars,
        maxCloudChars: state.remoteConfig.maxCloudChars,
      },
    });

    if (decision.route === 'blocked') {
      setLastBlockedDecision(decision);
      setVeilState({ errorMessage: decision.reasons.join(' ') });
      return;
    }

    setLastBlockedDecision(null);

    if (decision.route === 'cloud') {
      setVeilState({ pendingConsentDecision: decision });
      return;
    }

    void executePipeline(decision);
  };

  const handleRequestCloudDetails = (): void => {
    if (!state.prepared || state.neverLeaveDevice) {
      return;
    }
    if (!state.isOnline) {
      setVeilState({ errorMessage: 'Connect to the internet to request cloud analysis.' });
      return;
    }
    const cloudDecision: RoutingDecision = {
      route: 'cloud',
      reasons: [
        'On-device structured details were unavailable; user requested cloud fallback on redacted text.',
      ],
      thresholds: {
        maxOnDeviceChars: state.remoteConfig.maxOnDeviceChars,
        maxCloudChars: state.remoteConfig.maxCloudChars,
      },
      nanoState: state.nanoState,
      requiresConsent: true,
      canTruncateOrSplit: false,
    };
    setVeilState({ pendingConsentDecision: cloudDecision });
  };

  const handleTruncateAndRetry = (): void => {
    const truncated = state.rawText.slice(0, state.remoteConfig.maxOnDeviceChars);
    updateDocumentText(truncated);
  };

  const handleTryShorterExcerpt = (): void => {
    const targetLen =
      state.rawText.length > 200
        ? Math.min(state.remoteConfig.maxOnDeviceChars, Math.floor(state.rawText.length / 2))
        : state.rawText.length;
    updateDocumentText(state.rawText.slice(0, targetLen));
    document.getElementById('doc-input')?.focus();
  };

  const handleToggleSync = (enabled: boolean): void => {
    if (!enabled) {
      setVeilState({ syncEnabled: false, syncError: null });
      return;
    }
    const app = firebaseAppRef.current;
    if (!app || state.neverLeaveDevice) {
      return;
    }
    setVeilState({ syncEnabled: true, historyLoading: true, syncError: null });
    void ensureAnonymousUser(app)
      .then((user) => {
        setVeilState({ syncUid: user.uid });
        return listExplanationRecords(app, user.uid);
      })
      .then((history) => {
        setVeilState({ history, historyLoading: false });
      })
      .catch(() => {
        setVeilState({
          syncEnabled: false,
          historyLoading: false,
          syncError: 'Could not enable account sync.',
        });
      });
  };

  const handleOpenHistoryRecord = (record: SyncedExplanationRecord): void => {
    const entities = Object.entries(record.entityCounts).map(([type, count]) => ({
      type: type as keyof typeof record.entityCounts,
      placeholder: `[${type}]`,
      count,
    }));
    setVeilState({
      activeTab: 'explanation',
      showRealValues: false,
      result: {
        explanation: record.explanation,
        receipt: {
          route: record.route,
          backend: record.route === 'on_device' ? 'on_device' : 'in_cloud',
          modelLabel:
            record.route === 'on_device'
              ? 'Gemini Nano (on-device)'
              : state.remoteConfig.cloudModel,
          latencyMs: 0,
          bytesSent: 0,
          redactedPayloadSent: null,
          entities,
          stats: summarizePrivacyStats(entities),
          routingDecision: {
            route: record.route,
            reasons: ['Loaded from synced account history (placeholder-only record).'],
            thresholds: {
              maxOnDeviceChars: state.remoteConfig.maxOnDeviceChars,
              maxCloudChars: state.remoteConfig.maxCloudChars,
            },
            nanoState: state.nanoState,
            requiresConsent: record.route === 'cloud',
            canTruncateOrSplit: false,
          },
          configSource: state.remoteConfig.source,
          promptVersion: record.promptVersion,
          repaired: false,
          degraded: false,
        },
      },
    });
  };

  const handleDeleteHistoryOne = (id: string): void => {
    const app = firebaseAppRef.current;
    const uid = state.syncUid;
    if (!app || !uid) {
      return;
    }
    void deleteExplanationRecord(app, uid, id)
      .then(() => {
        setVeilState({ history: state.history.filter((item) => item.id !== id) });
      })
      .catch(() => {
        setVeilState({ syncError: 'Failed to delete explanation.' });
      });
  };

  const handleDeleteAllHistory = (): void => {
    const app = firebaseAppRef.current;
    if (!app) {
      return;
    }
    void deleteAllUserData(app)
      .then(() => {
        setVeilState({
          history: [],
          syncEnabled: false,
          syncUid: null,
          syncError: null,
        });
      })
      .catch(() => {
        setVeilState({ syncError: 'Failed to delete all account data.' });
      });
  };

  const handleCycleTheme = (): void => {
    const idx = THEME_ORDER.indexOf(state.theme);
    const next = THEME_ORDER[(idx + 1) % THEME_ORDER.length] ?? 'light';
    setVeilState({ theme: next });
  };

  const loadSample = (sampleId: 'lab' | 'loan' | 'rental'): void => {
    const found = SAMPLE_DOCUMENTS.find((s) => s.id === sampleId);
    if (!found) {
      return;
    }
    setActiveSampleId(found.id);
    updateDocumentText(found.text);
  };

  const showDebugLink = import.meta.env.DEV;

  return (
    <div class="app-shell">
      <a href="#main-workspace" class="skip-link">
        Skip to main content
      </a>

      <header class="site-header">
        <a href="#/" class="brand-link">
          <svg width="32" height="32" viewBox="0 0 64 64" fill="none" aria-hidden="true">
            <rect width="64" height="64" rx="16" fill="#F6F1E3" stroke="#E2DAC3" stroke-width="2" />
            <path
              d="M32 12L48 19V31C48 41.5 41.2 50.6 32 54C22.8 50.6 16 41.5 16 31V19L32 12Z"
              fill="#1F5D3A"
            />
            <path
              d="M24 27H40M24 33H36"
              stroke="#FBF8EE"
              stroke-width="2.5"
              stroke-linecap="round"
            />
            <circle cx="41" cy="37" r="4" fill="#C9A227" />
          </svg>
          <span class="brand-wordmark">Veil</span>
        </a>

        <nav class="header-nav" aria-label="Primary">
          <a href="#results-section" class="nav-link">
            How it works
          </a>
          <a
            href="#results-section"
            class="nav-link"
            onClick={(e) => {
              e.preventDefault();
              setVeilState({ activeTab: 'receipt' });
              document.getElementById('results-section')?.scrollIntoView({ behavior: 'smooth' });
            }}
          >
            Privacy receipt
          </a>
          <a href="#footer-github" class="nav-link">
            GitHub
          </a>
          {showDebugLink && (
            <a href="#/debug" class="nav-link">
              Debug
            </a>
          )}
          <button
            type="button"
            class="btn-ghost btn-sm"
            onClick={handleCycleTheme}
            aria-label={`Theme: ${state.theme}. Click to switch.`}
          >
            Theme: {state.theme}
          </button>
        </nav>
      </header>

      <section class="hero" aria-label="Introduction">
        <h1 class="hero-title">
          Understand any sensitive document without handing over your private data
        </h1>
        <p class="hero-subline">
          Veil redacts on your device first, then explains with on-device AI, using the cloud only
          with your consent.
        </p>
        <div class="hero-cta-row">
          <button
            type="button"
            class="btn-primary"
            onClick={() => {
              loadSample('lab');
              document.getElementById('doc-input')?.focus();
            }}
          >
            Try a sample
          </button>
          <button
            type="button"
            class="btn-secondary"
            onClick={() => {
              document.getElementById('doc-input')?.focus();
            }}
          >
            Paste your own
          </button>
        </div>

        <div class="trust-chips" aria-label="Privacy guarantees">
          <span class="trust-chip">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M12 3L19 6V11C19 15.8 16 19.9 12 21.5C8 19.9 5 15.8 5 11V6L12 3Z"
                stroke="currentColor"
                stroke-width="2"
              />
            </svg>
            Redacted on your device
          </span>
          <span class="trust-chip">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <rect
                x="4"
                y="4"
                width="16"
                height="16"
                rx="3"
                stroke="currentColor"
                stroke-width="2"
              />
              <path d="M9 9H15V15H9V9Z" stroke="currentColor" stroke-width="2" />
            </svg>
            On-device AI (Gemini Nano)
          </span>
          <span class="trust-chip">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M8 7L3 12L8 17M16 7L21 12L16 17M14 5L10 19"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
              />
            </svg>
            Open source, Apache-2.0
          </span>
        </div>
      </section>

      <StatusBar
        nanoState={state.nanoState}
        downloadProgress={state.nanoDownloadProgress}
        isOnline={state.isOnline}
        neverLeaveDevice={state.neverLeaveDevice}
        onDownloadNano={handleDownloadNano}
        onToggleNeverLeave={(enabled) => {
          setVeilState({
            neverLeaveDevice: enabled,
            syncEnabled: enabled ? false : state.syncEnabled,
          });
        }}
        onClearSession={() => {
          cancelInFlightRun(false);
          destroyWarmSession();
          setActiveSampleId(null);
          clearVeilSession();
        }}
      />

      <main id="main-workspace" class="workspace">
        <section class="card input-card" aria-label="Your document">
          <h2 class="card-heading">Your document</h2>

          <div class="sample-toolbar">
            <div class="segmented-group" role="group" aria-label="Sample documents">
              {SAMPLE_DOCUMENTS.map((sample) => (
                <button
                  key={sample.id}
                  type="button"
                  class={`segment-btn ${activeSampleId === sample.id ? 'segment-btn-active' : ''}`}
                  onClick={() => {
                    loadSample(sample.id);
                  }}
                >
                  {SAMPLE_SHORT_LABELS[sample.id]}
                </button>
              ))}
            </div>

            <label class="btn-secondary btn-sm upload-label">
              Upload PDF
              <input
                ref={fileInputRef}
                type="file"
                accept="application/pdf,.pdf"
                class="sr-only"
                onChange={handlePdfUpload}
              />
            </label>
          </div>

          <label htmlFor="doc-input" class="field-label">
            Document text
          </label>
          <textarea
            id="doc-input"
            class="textarea"
            rows={7}
            placeholder="Paste a lab report, loan agreement, rental lease, or upload a text-based PDF…"
            value={state.rawText}
            onInput={(e) => {
              setActiveSampleId(null);
              updateDocumentText(e.currentTarget.value);
            }}
          />

          {state.redactionError && (
            <div class="error-box" role="alert">
              {state.redactionError}
            </div>
          )}

          <div class="input-footer">
            <p class="char-hint">
              {String(state.rawText.length)} / {String(MAX_INPUT_LENGTH)} chars · On-device limit{' '}
              {String(state.remoteConfig.maxOnDeviceChars)}
              {state.prepared ? ` · ${String(state.prepared.stats.uniqueEntities)} masked` : ''}
            </p>
            <button
              type="button"
              class="btn-primary"
              disabled={!state.prepared || state.isGenerating}
              onClick={handleExplainClick}
            >
              {state.isGenerating ? 'Explaining…' : 'Explain document'}
            </button>
          </div>

          {state.prepared && (
            <RedactionPreview
              rawText={state.rawText}
              prepared={state.prepared}
              unredactedPlaceholders={state.unredactedPlaceholders}
              onTogglePlaceholder={handleTogglePlaceholder}
            />
          )}
        </section>

        <ResultsPanel
          isGenerating={state.isGenerating}
          inferencePhase={state.inferencePhase}
          elapsedMs={state.elapsedMs}
          streamingText={state.streamingText}
          errorMessage={state.errorMessage}
          result={state.result}
          failureReceipt={state.failureReceipt}
          vault={state.prepared?.effectiveVault ?? new Map()}
          showRealValues={state.showRealValues}
          activeTab={state.activeTab}
          onToggleRealValues={() => {
            setVeilState({ showRealValues: !state.showRealValues });
          }}
          onSelectTab={(tab) => {
            setVeilState({ activeTab: tab });
          }}
          onCancelRun={() => {
            cancelInFlightRun(true);
          }}
          onRetryRun={handleExplainClick}
          onRequestCloudDetails={handleRequestCloudDetails}
          canTruncate={lastBlockedDecision?.canTruncateOrSplit ?? false}
          onTruncateAndRetry={handleTruncateAndRetry}
          onTryShorterExcerpt={handleTryShorterExcerpt}
          syncEnabled={state.syncEnabled}
          neverLeaveDevice={state.neverLeaveDevice}
          isOnline={state.isOnline}
          history={state.history}
          historyLoading={state.historyLoading}
          syncError={state.syncError}
          onToggleSync={handleToggleSync}
          onOpenHistoryRecord={handleOpenHistoryRecord}
          onDeleteHistoryOne={handleDeleteHistoryOne}
          onDeleteAllHistory={handleDeleteAllHistory}
        />
      </main>

      {state.pendingConsentDecision && state.prepared && (
        <ConsentModal
          decision={state.pendingConsentDecision}
          prepared={state.prepared}
          onApprove={() => {
            const decision = state.pendingConsentDecision;
            if (decision) {
              void executePipeline(decision, grantCloudConsent());
            }
          }}
          onCancel={() => {
            setVeilState({ pendingConsentDecision: null });
          }}
          onKeepLocal={() => {
            setVeilState({
              neverLeaveDevice: true,
              syncEnabled: false,
              pendingConsentDecision: null,
            });
          }}
        />
      )}

      <footer id="footer-github" class="app-footer">
        <span>Apache-2.0 · No document text is logged or stored without opt-in.</span>
        <span>
          <a href="https://github.com/Jyotirmoy-006/Veil" target="_blank" rel="noopener noreferrer">
            GitHub
          </a>{' '}
          · #BuildHybridAI
        </span>
      </footer>
    </div>
  );
}
