import { setTimeout } from 'node:timers/promises';

/** How long to wait before a file or a turn is tried again. */
export const retryDelayMs = 10;

/** How often a file that is in use is tried; with the delay, somewhat over a second. */
const mostTries = 100;

/** What Windows answers while another program holds a file open. Elsewhere they mean a refusal, reported a second late. */
const inUseCodes = ['EACCES', 'EBUSY', 'EPERM'];

/**
 * @param error - what a call of the file system rejected with.
 * @param codes - error codes, such as `ENOENT`.
 * @returns whether the error has one of the codes.
 */
export function hasErrorCode(error: unknown, codes: readonly string[]): boolean {
  return (
    error instanceof Error &&
    'code' in error &&
    typeof error.code === 'string' &&
    codes.includes(error.code)
  );
}

/**
 * Does something with a file, and tries again for about a second while another program, such as a web server or a virus
 * scanner, keeps it in use.
 *
 * @param access - the call; it must be safe to repeat.
 * @returns what the call gives; rejects with its last error.
 */
export async function accessWhenFree<T>(access: () => Promise<T>): Promise<T> {
  for (let tries = 1; ; tries += 1) {
    try {
      return await access();
    } catch (error) {
      if (tries === mostTries || !hasErrorCode(error, inUseCodes)) {
        throw error;
      }
    }
    await setTimeout(retryDelayMs);
  }
}
