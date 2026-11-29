export type WatchdogTimeoutKind = 'NO_FIRST_TOKEN' | 'STEP_TIMEOUT' | 'CANCELLED';

export class WatchdogError extends Error {
  readonly kind: WatchdogTimeoutKind;

  constructor(kind: WatchdogTimeoutKind, message: string) {
    super(message);
    this.name = 'WatchdogError';
    this.kind = kind;
  }
}

export interface WatchdogOptions<T> {
  readonly signal?: AbortSignal;
  readonly firstTokenTimeoutMs: number;
  readonly stepTimeoutMs: number;
  readonly execute: (ctx: {
    readonly signal: AbortSignal;
    readonly notifyFirstToken: () => void;
  }) => Promise<T>;
}

/**
 * Runs an async AI step with a no-first-token timeout, a total step timeout,
 * and AbortSignal cancellation. Never logs or echoes document text.
 */
export async function runWithWatchdog<T>(options: WatchdogOptions<T>): Promise<T> {
  const { signal: externalSignal, firstTokenTimeoutMs, stepTimeoutMs, execute } = options;

  if (externalSignal?.aborted) {
    throw new WatchdogError('CANCELLED', 'Run was cancelled.');
  }

  const controller = new AbortController();
  let settled = false;
  let receivedFirstToken = false;
  let firstTokenTimer: ReturnType<typeof setTimeout> | undefined;
  let stepTimer: ReturnType<typeof setTimeout> | undefined;

  const cleanup = (): void => {
    if (firstTokenTimer !== undefined) {
      clearTimeout(firstTokenTimer);
      firstTokenTimer = undefined;
    }
    if (stepTimer !== undefined) {
      clearTimeout(stepTimer);
      stepTimer = undefined;
    }
    externalSignal?.removeEventListener('abort', onExternalAbort);
  };

  let rejectFn: ((err: Error) => void) | null = null;

  const onExternalAbort = (): void => {
    if (settled) return;
    settled = true;
    controller.abort();
    cleanup();
    rejectFn?.(new WatchdogError('CANCELLED', 'Run was cancelled.'));
  };

  externalSignal?.addEventListener('abort', onExternalAbort, { once: true });

  return await new Promise<T>((resolve, reject) => {
    rejectFn = reject;

    firstTokenTimer = setTimeout(() => {
      if (settled || receivedFirstToken) return;
      settled = true;
      controller.abort();
      cleanup();
      reject(
        new WatchdogError(
          'NO_FIRST_TOKEN',
          `Model did not produce a first token within ${String(Math.round(firstTokenTimeoutMs / 1000))}s.`,
        ),
      );
    }, firstTokenTimeoutMs);

    stepTimer = setTimeout(() => {
      if (settled) return;
      settled = true;
      controller.abort();
      cleanup();
      reject(
        new WatchdogError(
          'STEP_TIMEOUT',
          `Step exceeded the ${String(Math.round(stepTimeoutMs / 1000))}s time limit.`,
        ),
      );
    }, stepTimeoutMs);

    const notifyFirstToken = (): void => {
      if (!receivedFirstToken) {
        receivedFirstToken = true;
        if (firstTokenTimer !== undefined) {
          clearTimeout(firstTokenTimer);
          firstTokenTimer = undefined;
        }
      }
    };

    execute({ signal: controller.signal, notifyFirstToken })
      .then((value) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(value);
      })
      .catch((err: unknown) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(err instanceof Error ? err : new Error('Step execution failed.'));
      });
  });
}
