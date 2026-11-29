import { initializeApp, type FirebaseApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaEnterpriseProvider, type AppCheck } from 'firebase/app-check';
import { isFirebaseConfigured, loadFirebaseEnv } from '../lib/env';

declare global {
  interface Window {
    FIREBASE_APPCHECK_DEBUG_TOKEN?: boolean | string;
  }
}

export interface FirebaseServices {
  app: FirebaseApp;
  appCheck: AppCheck | null;
  appCheckStatus: 'active' | 'debug' | 'unconfigured';
}

let cachedServices: FirebaseServices | null = null;

/**
 * Initializes the Firebase app and App Check.
 * Uses ReCaptchaEnterpriseProvider in all environments; in local dev only,
 * sets FIREBASE_APPCHECK_DEBUG_TOKEN when VITE_APP_CHECK_DEBUG_TOKEN is enabled.
 */
export function initFirebase(): FirebaseServices {
  if (cachedServices) {
    return cachedServices;
  }

  const env = loadFirebaseEnv();
  if (!isFirebaseConfigured(env)) {
    throw new Error(
      'Firebase is not configured. Copy .env.example to .env.local and set VITE_FIREBASE_* values.',
    );
  }

  const app = initializeApp({
    apiKey: env.apiKey,
    authDomain: env.authDomain,
    projectId: env.projectId,
    storageBucket: env.storageBucket,
    messagingSenderId: env.messagingSenderId,
    appId: env.appId,
  });

  let appCheck: AppCheck | null = null;
  let appCheckStatus: FirebaseServices['appCheckStatus'] = 'unconfigured';

  if (import.meta.env.DEV && env.appCheckDebugToken !== false) {
    window.FIREBASE_APPCHECK_DEBUG_TOKEN = env.appCheckDebugToken;
    appCheckStatus = 'debug';
  }

  if (env.recaptchaSiteKey.length > 0 && !env.recaptchaSiteKey.startsWith('your-')) {
    appCheck = initializeAppCheck(app, {
      provider: new ReCaptchaEnterpriseProvider(env.recaptchaSiteKey),
      isTokenAutoRefreshEnabled: true,
    });
    if (appCheckStatus !== 'debug') {
      appCheckStatus = 'active';
    }
  }

  cachedServices = { app, appCheck, appCheckStatus };
  return cachedServices;
}
