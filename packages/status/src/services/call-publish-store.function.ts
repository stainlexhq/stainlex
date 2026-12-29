import { PublishFailedException } from '../exceptions/publish-failed.exception.js';

/**
 * Makes one call to the public store, and turns its failure into the one a publishing pass reports.
 *
 * @param action - what the call does, such as `write "index.html"`.
 * @param call - makes the call.
 * @returns what the store answered.
 * @throws {PublishFailedException} when the call fails.
 */
export async function callPublishStore<T>(action: string, call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (error) {
    throw new PublishFailedException(
      action,
      error instanceof Error ? error.message : String(error),
    );
  }
}
