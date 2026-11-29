// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const BASE_ENV = {
  apiKey: 'AIzaTestKey1234567890',
  authDomain: 'veil-test.firebaseapp.com',
  projectId: 'veil-test',
  storageBucket: 'veil-test.firebasestorage.app',
  messagingSenderId: '123456789012',
  appId: '1:123456789012:web:abcdef',
  recaptchaSiteKey: '6LcEnterpriseTestKeyId',
  appCheckDebugToken: false as boolean | string,
};

afterEach(() => {
  vi.resetModules();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
  delete window.FIREBASE_APPCHECK_DEBUG_TOKEN;
});

describe('initFirebase & App Check provider', () => {
  it('initializes App Check with ReCaptchaEnterpriseProvider and isTokenAutoRefreshEnabled', async () => {
    const mockApp = { name: '[DEFAULT]' };
    const initializeApp = vi.fn(() => mockApp);
    const initializeAppCheck = vi.fn(() => ({ app: mockApp }));
    class MockEnterpriseProvider {
      public readonly siteKey: string;
      constructor(siteKey: string) {
        this.siteKey = siteKey;
      }
    }

    vi.doMock('firebase/app', () => ({ initializeApp }));
    vi.doMock('firebase/app-check', () => ({
      initializeAppCheck,
      ReCaptchaEnterpriseProvider: MockEnterpriseProvider,
    }));
    vi.doMock('../../src/lib/env', () => ({
      loadFirebaseEnv: () => ({ ...BASE_ENV }),
      isFirebaseConfigured: () => true,
    }));

    const { initFirebase } = await import('../../src/firebase/app');
    const services = initFirebase();

    expect(services.appCheckStatus).toBe('active');
    expect(initializeAppCheck).toHaveBeenCalledTimes(1);
    const callArgs = initializeAppCheck.mock.calls[0] as unknown as [
      unknown,
      { provider: MockEnterpriseProvider; isTokenAutoRefreshEnabled: boolean },
    ];
    expect(callArgs[0]).toBe(mockApp);
    expect(callArgs[1].provider).toBeInstanceOf(MockEnterpriseProvider);
    expect(callArgs[1].provider.siteKey).toBe('6LcEnterpriseTestKeyId');
    expect(callArgs[1].isTokenAutoRefreshEnabled).toBe(true);
    expect(window.FIREBASE_APPCHECK_DEBUG_TOKEN).toBeUndefined();
  });

  it('sets FIREBASE_APPCHECK_DEBUG_TOKEN only in DEV when enabled, and never in prod env', async () => {
    const mockApp = { name: '[DEFAULT]' };
    const initializeApp = vi.fn(() => mockApp);
    const initializeAppCheck = vi.fn(() => ({ app: mockApp }));
    class MockEnterpriseProvider {
      constructor(public readonly siteKey: string) {}
    }

    vi.doMock('firebase/app', () => ({ initializeApp }));
    vi.doMock('firebase/app-check', () => ({
      initializeAppCheck,
      ReCaptchaEnterpriseProvider: MockEnterpriseProvider,
    }));
    vi.doMock('../../src/lib/env', () => ({
      loadFirebaseEnv: () => ({ ...BASE_ENV, appCheckDebugToken: true }),
      isFirebaseConfigured: () => true,
    }));

    const { initFirebase } = await import('../../src/firebase/app');
    const services = initFirebase();
    expect(services.appCheckStatus).toBe('debug');
    expect(window.FIREBASE_APPCHECK_DEBUG_TOKEN).toBe(true);

    // Verify source gates debug token behind import.meta.env.DEV and does not use ReCaptchaV3Provider
    const appSource = readFileSync(resolve(process.cwd(), 'src/firebase/app.ts'), 'utf8');
    expect(appSource).toContain('import.meta.env.DEV');
    expect(appSource).toContain('ReCaptchaEnterpriseProvider');
    expect(appSource).not.toContain('ReCaptchaV3Provider');
  });
});
