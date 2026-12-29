import type { DomainException } from '@stainlex/diagnostics';

/**
 * Waits for work, but not for ever.
 *
 * @param work - the work. It is not stopped, only no longer waited for.
 * @param timeoutMs - how long to wait.
 * @param toTimeoutException - makes what to reject with when the time is over.
 * @returns what the work gives; rejects with its error, or when the time is over.
 */
export async function withinTime<T>(
  work: Promise<T>,
  timeoutMs: number,
  toTimeoutException: () => DomainException,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(toTimeoutException()), timeoutMs);
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
