import { describe, expect, it, vi } from 'vitest';
import { runWithWatchdog, WatchdogError } from '../../src/ai/watchdog';

describe('Watchdog (no-first-token, step timeout, cancellation)', () => {
  it('aborts with NO_FIRST_TOKEN when no token arrives before firstTokenTimeoutMs', async () => {
    await expect(
      runWithWatchdog({
        firstTokenTimeoutMs: 25,
        stepTimeoutMs: 200,
        execute: () => new Promise(() => {}),
      }),
    ).rejects.toMatchObject({ name: 'WatchdogError', kind: 'NO_FIRST_TOKEN' });
  });

  it('aborts with STEP_TIMEOUT when first token arrives but step exceeds stepTimeoutMs', async () => {
    await expect(
      runWithWatchdog({
        firstTokenTimeoutMs: 50,
        stepTimeoutMs: 40,
        execute: ({ notifyFirstToken }) => {
          notifyFirstToken();
          return new Promise(() => {});
        },
      }),
    ).rejects.toMatchObject({ name: 'WatchdogError', kind: 'STEP_TIMEOUT' });
  });

  it('aborts immediately on external AbortSignal and ignores late resolution', async () => {
    const controller = new AbortController();
    const lateSpy = vi.fn();

    const promise = runWithWatchdog({
      signal: controller.signal,
      firstTokenTimeoutMs: 500,
      stepTimeoutMs: 1000,
      execute: () =>
        new Promise((resolve) => {
          setTimeout(() => {
            lateSpy();
            resolve('late-value');
          }, 80);
        }),
    });

    controller.abort();
    await expect(promise).rejects.toBeInstanceOf(WatchdogError);
    await expect(promise).rejects.toMatchObject({ kind: 'CANCELLED' });
  });
});
