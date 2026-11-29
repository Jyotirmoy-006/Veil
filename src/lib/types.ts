import type { InferenceMode, InferenceSource } from 'firebase/ai';

export type NanoAvailabilityState = 'available' | 'downloading' | 'unavailable';

export interface FirebaseEnvConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  recaptchaSiteKey: string;
  appCheckDebugToken: string | boolean;
}

export interface HybridRunResult {
  text: string;
  backend: InferenceSource | 'unknown';
  latencyMs: number;
  availability: NanoAvailabilityState;
}

export type SupportedInferenceMode =
  | typeof InferenceMode.PREFER_ON_DEVICE
  | typeof InferenceMode.ONLY_ON_DEVICE
  | typeof InferenceMode.ONLY_IN_CLOUD;
