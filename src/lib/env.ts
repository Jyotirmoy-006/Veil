import type { FirebaseEnvConfig } from './types';

export const DEFAULT_GEMINI_CLOUD_MODEL = 'gemini-4-hydrogen';

function readEnv(key: keyof ImportMetaEnv): string {
  const value: unknown = import.meta.env[key];
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * Returns the cloud-hosted Gemini model name from VITE_GEMINI_CLOUD_MODEL,
 * falling back to DEFAULT_GEMINI_CLOUD_MODEL.
 */
export function loadCloudModel(): string {
  const configured = readEnv('VITE_GEMINI_CLOUD_MODEL');
  return configured.length > 0 ? configured : DEFAULT_GEMINI_CLOUD_MODEL;
}

/**
 * Loads Firebase & App Check configuration from Vite environment variables.
 * Note: Firebase web config values are public client identifiers, not secrets.
 */
export function loadFirebaseEnv(): FirebaseEnvConfig {
  const rawDebug = readEnv('VITE_APP_CHECK_DEBUG_TOKEN');
  let appCheckDebugToken: string | boolean = false;

  // Debug tokens are strictly disallowed in production builds.
  if (import.meta.env.DEV && rawDebug !== '' && rawDebug.toLowerCase() !== 'false') {
    appCheckDebugToken = rawDebug.toLowerCase() === 'true' ? true : rawDebug;
  }

  return {
    apiKey: readEnv('VITE_FIREBASE_API_KEY'),
    authDomain: readEnv('VITE_FIREBASE_AUTH_DOMAIN'),
    projectId: readEnv('VITE_FIREBASE_PROJECT_ID'),
    storageBucket: readEnv('VITE_FIREBASE_STORAGE_BUCKET'),
    messagingSenderId: readEnv('VITE_FIREBASE_MESSAGING_SENDER_ID'),
    appId: readEnv('VITE_FIREBASE_APP_ID'),
    recaptchaSiteKey: readEnv('VITE_RECAPTCHA_SITE_KEY'),
    appCheckDebugToken,
  };
}

export function isFirebaseConfigured(config: FirebaseEnvConfig): boolean {
  return (
    config.apiKey.length > 0 &&
    config.projectId.length > 0 &&
    config.appId.length > 0 &&
    !config.apiKey.startsWith('your-')
  );
}
