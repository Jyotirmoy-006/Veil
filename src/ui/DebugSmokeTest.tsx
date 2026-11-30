import type { JSX } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { checkNanoAvailability, parseInferenceMode, runHybridInference } from '../ai/hybrid';
import { initFirebase, type FirebaseServices } from '../firebase/app';
import {
  getDefaultRemoteConfig,
  loadRemoteConfig,
  type VeilRemoteConfig,
} from '../firebase/remoteConfig';
import type { NanoAvailabilityState } from '../lib/types';

const DEFAULT_SAMPLE_PROMPT =
  'Summarize in one sentence: Hemoglobin 9.1 g/dL (low), WBC 11,200 (high).';

export function DebugSmokeTest(): JSX.Element {
  const [prompt, setPrompt] = useState(DEFAULT_SAMPLE_PROMPT);
  const [mode, setMode] = useState('PREFER_ON_DEVICE');
  const [nanoState, setNanoState] = useState<NanoAvailabilityState>('unavailable');
  const [backend, setBackend] = useState('—');
  const [latency, setLatency] = useState('—');
  const [output, setOutput] = useState('Ready. Click Run to test hybrid inference.');
  const [isRunning, setIsRunning] = useState(false);
  const [services, setServices] = useState<FirebaseServices | null>(null);
  const [remoteConfig, setRemoteConfig] = useState<VeilRemoteConfig>(getDefaultRemoteConfig());

  useEffect(() => {
    try {
      const fb = initFirebase();
      setServices(fb);
      void loadRemoteConfig(fb.app).then(setRemoteConfig);
    } catch (err) {
      setOutput(err instanceof Error ? err.message : 'Firebase initialization failed.');
    }
    void checkNanoAvailability().then(setNanoState);
  }, []);

  const handleRun = (): void => {
    if (!services) {
      setOutput('Firebase is not initialized.');
      return;
    }
    setIsRunning(true);
    setOutput('Running inference…');
    void runHybridInference(services.app, prompt, parseInferenceMode(mode))
      .then((res) => {
        setOutput(res.text);
        setBackend(res.backend);
        setLatency(`${String(res.latencyMs)} ms`);
        setNanoState(res.availability);
      })
      .catch((err: unknown) => {
        setOutput(err instanceof Error ? err.message : 'Inference failed.');
        setBackend('Error');
      })
      .finally(() => {
        setIsRunning(false);
      });
  };

  return (
    <main class="container debug-container">
      <header class="header">
        <div class="brand">
          <h1>Veil Debug Smoke Test</h1>
          <a href="#/" class="btn-ghost btn-sm">
            Back to Veil
          </a>
        </div>
        <p class="muted-text">Development-only hybrid inference smoke test (/#/debug).</p>
      </header>

      <section class="card">
        <label htmlFor="debug-prompt" class="field-label">
          Prompt
        </label>
        <textarea
          id="debug-prompt"
          class="textarea"
          rows={4}
          value={prompt}
          onInput={(e) => {
            setPrompt(e.currentTarget.value);
          }}
        />
        <div class="controls-row">
          <select
            aria-label="Inference mode"
            class="select"
            value={mode}
            onChange={(e) => {
              setMode(e.currentTarget.value);
            }}
          >
            <option value="PREFER_ON_DEVICE">Prefer on-device</option>
            <option value="ONLY_ON_DEVICE">Only on-device</option>
            <option value="ONLY_IN_CLOUD">Only in cloud</option>
          </select>
          <button type="button" class="btn-primary" disabled={isRunning} onClick={handleRun}>
            Run
          </button>
        </div>
      </section>

      <section class="card">
        <div class="metrics-grid">
          <div class="metric-card">
            <span class="metric-label">Nano</span>
            <span class="metric-value">{nanoState}</span>
          </div>
          <div class="metric-card">
            <span class="metric-label">Backend</span>
            <span class="metric-value">{backend}</span>
          </div>
          <div class="metric-card">
            <span class="metric-label">Latency</span>
            <span class="metric-value">{latency}</span>
          </div>
          <div class="metric-card">
            <span class="metric-label">Config Source</span>
            <span class="metric-value">{remoteConfig.source}</span>
          </div>
        </div>
        <p class="muted-text">
          Model: {remoteConfig.cloudModel} · Max On-Device: {String(remoteConfig.maxOnDeviceChars)}{' '}
          · Cloud Enabled: {String(remoteConfig.cloudEnabled)} · Prompt:{' '}
          {remoteConfig.promptVersion}
        </p>
        <pre class="consent-payload">{output}</pre>
      </section>
    </main>
  );
}
