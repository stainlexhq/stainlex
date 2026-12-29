import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Does the work that a request leaves for after its answer, such as sending a mail (F50, design part 2 §9.4): what
 * `waitUntil` does on Workers.
 *
 * @remarks
 * The time of an answer must not tell what the work found out, so none of it begins before the answer has left, or the
 * client has hung up. A server that stops waits for it with {@link finish}.
 */
export class AfterAnswerService {
  /** For whatever a request calls: the end of its own answer. */
  private readonly presentAnswer = new AsyncLocalStorage<Promise<void>>();

  private readonly unfinished = new Set<Promise<void>>();

  /**
   * Runs the handling of one request, and remembers whose answer its work has to wait for.
   *
   * @param answered - settles once the answer has left, or never will.
   * @param handle - handles the request.
   * @returns what the handling gives.
   */
  track<T>(answered: Promise<void>, handle: () => Promise<T>): Promise<T> {
    return this.presentAnswer.run(answered, handle);
  }

  /**
   * Does some work once the answer to the present request has left; at once when it already has, or outside of a request.
   *
   * @param work - the work, which reports its own failures. One that rejects all the same does not stop the server.
   */
  run(work: () => Promise<void>): void {
    const running = (this.presentAnswer.getStore() ?? Promise.resolve())
      .then(work)
      .catch(() => undefined)
      .finally(() => this.unfinished.delete(running));
    this.unfinished.add(running);
  }

  /** @returns once all work is done, also what other work left behind. */
  async finish(): Promise<void> {
    while (this.unfinished.size > 0) {
      await Promise.all(this.unfinished);
    }
  }
}
