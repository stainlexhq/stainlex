import type { DomainException } from '@stainlex/diagnostics';

/**
 * Waits for work as long as it goes on, however long that is.
 *
 * @param begin - begins the work, which calls what it is given each time it got a step further.
 * @param patienceMs - how long to wait for the next step, and for the first.
 * @param toTimeoutException - makes what to reject with when none came.
 * @returns what the work gives; rejects with its error, or when it stands still. It is not stopped then, only no longer waited for.
 */
export async function whileGoingOn<T>(
  begin: (noteProgress: () => void) => Promise<T>,
  patienceMs: number,
  toTimeoutException: () => DomainException,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let isOver = false;
  const { promise: timeout, reject } = Promise.withResolvers<never>();
  const waitAnew = (): void => {
    if (isOver) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      reject(toTimeoutException());
    }, patienceMs);
  };
  waitAnew();
  try {
    return await Promise.race([begin(waitAnew), timeout]);
  } finally {
    isOver = true;
    clearTimeout(timer);
  }
}
