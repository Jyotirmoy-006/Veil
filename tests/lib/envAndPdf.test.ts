import type { FirebaseApp } from 'firebase/app';
import { describe, expect, it } from 'vitest';
import { loadRemoteConfig } from '../../src/firebase/remoteConfig';
import { isFirebaseConfigured, loadCloudModel, loadFirebaseEnv } from '../../src/lib/env';
import { extractTextFromPdf, MAX_PDF_FILE_BYTES, PdfExtractionError } from '../../src/lib/pdf';
import { SAMPLE_DOCUMENTS } from '../../src/lib/samples';

describe('Env, PDF validation, Samples, and Offline Remote Config', () => {
  it('loads default cloud model and validates Firebase config placeholders', () => {
    expect(loadCloudModel()).toBe('gemini-4-hydrogen');
    const env = loadFirebaseEnv();
    expect(isFirebaseConfigured({ ...env, apiKey: 'your-firebase-api-key' })).toBe(false);
    expect(isFirebaseConfigured({ ...env, apiKey: '' })).toBe(false);
    expect(
      isFirebaseConfigured({
        ...env,
        apiKey: 'AIzaTestKey',
        projectId: 'proj-1',
        appId: '1:1:web:1',
      }),
    ).toBe(true);
  });

  it('rejects oversized PDFs before loading pdfjs-dist', async () => {
    const oversizedFile = {
      size: MAX_PDF_FILE_BYTES + 1,
    } as File;

    await expect(extractTextFromPdf(oversizedFile)).rejects.toThrow(PdfExtractionError);
  });

  it('provides 3 built-in fake sample documents', () => {
    expect(SAMPLE_DOCUMENTS).toHaveLength(3);
  });

  it('returns compiled defaults from loadRemoteConfig when offline', async () => {
    const origNav = globalThis.navigator;
    Object.defineProperty(globalThis, 'navigator', {
      value: { onLine: false },
      configurable: true,
    });
    try {
      const cfg = await loadRemoteConfig({} as FirebaseApp);
      expect(cfg.source).toBe('default');
      expect(cfg.cloudModel).toBe('gemini-4-hydrogen');
    } finally {
      Object.defineProperty(globalThis, 'navigator', {
        value: origNav,
        configurable: true,
      });
    }
  });
});
