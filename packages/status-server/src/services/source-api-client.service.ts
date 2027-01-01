import type { IMonitorHttpExchange } from '@stainlex/monitor';

import type { ImportSource } from '../enums/import-source.enum.js';
import { SourceProblem } from '../enums/source-problem.enum.js';
import { SourceUnreadableException } from '../exceptions/source-unreadable.exception.js';
import type { JsonValue } from '../interfaces/i-json-value.js';
import type { IListPage } from '../interfaces/i-list-page.js';
import type { ISourceApi } from '../interfaces/i-source-api.js';
import type {
  ISourceAnswer,
  ISourceApiClientParts,
} from '../interfaces/i-source-api-client-parts.js';
import { isBeyondAnyList, isRepeatedPage, readListPage } from './list-page.function.js';
import { resolveBusyWaitMs, resolveSpentWaitMs } from './source-wait.function.js';

/** The longest of one wait. A longer one is several, so that a lease, which lasts two minutes, is renewed in between. */
const longestPauseMs = 60_000;

/** The status of a wrong key, of a missing one, and as far as we know of one that has ended. */
const unauthorizedStatus = 401;

/**
 * Reads the API of the service that a page is imported from, slowly: the only door of an import to it (F50, design part 3 §13 and
 * §15, X-7).
 *
 * @remarks
 * It calls the one host of that service, follows no redirect to another, and can only read. The key goes into one header. It is in no error
 * and no log, and neither is what came back, which may hold addresses. After too many requests, or a failure that may pass, it
 * waits and asks again, five times in all.
 *
 * **It waits as long as the service says** (`Retry-After`, else `RateLimit-Reset`), but never longer than ten minutes: then it asks
 * again, and after the fifth time it stops with a sentence that says so. A service that says that no request remains is not asked
 * before it takes one again.
 *
 * **A list that gives the same rows under the next number, in any order, has no end,** and neither has one of more pages than any account
 * has. Every list is read until an empty page, so that stops it too.
 */
export class SourceApiClient {
  /** Before then nothing is asked. */
  private nextRequestAtMs = 0;

  /** How long that was when it was settled. */
  private waitMs = 0;

  /** The last page of a list that came. */
  private lastPage: IListPage | null = null;

  /** @param parts - the service, its key, and what the client works with. */
  constructor(private readonly parts: ISourceApiClientParts) {
    // An import that was stopped a moment ago may just have asked something.
    this.waitFrom(parts.api.intervalMs);
  }

  /**
   * Reads one thing.
   *
   * @param path - what, below the address of the API. It must hold no secret.
   * @param idsBefore - of a list that goes on after a stop: `lastIds` of the page before.
   * @returns the answer: 200, or a refusal that is about this one thing. Rejects with the signal's reason after a stop.
   * @throws {SourceUnreadableException} when the key is refused, the trouble does not pass, or the list has no end.
   */
  async read(path: string, idsBefore?: string): Promise<ISourceAnswer> {
    const { busyWaitMs, failureWaitMs, intervalMs, source, triesAtMost } = this.parts.api;
    if (isBeyondAnyList(path)) this.refuseEndless(path);
    for (let tryNumber = 1; ; tryNumber += 1) {
      const exchange = await this.request(path);
      const trouble = findPassingTrouble(this.parts.api, exchange);
      if (trouble === null) {
        return this.takeAnswer(path, toAnswer(source, path, exchange), idsBefore);
      }
      if (tryNumber === triesAtMost) {
        throw new SourceUnreadableException(source, trouble, path, exchange.status);
      }
      const waitMs =
        trouble === SourceProblem.tooBusy
          ? resolveBusyWaitMs(exchange.headers, this.nowMs, busyWaitMs)
          : failureWaitMs;
      // With nothing left, every try before the reset would be lost, whatever this one failed of.
      const spentWaitMs = resolveSpentWaitMs(exchange.headers, this.nowMs);
      this.waitFrom(Math.max(waitMs, intervalMs, spentWaitMs));
    }
  }

  /**
   * Waits for the next turn, and takes it for a request that somebody else makes without the key, so that all keep to one pace.
   * Rejects with the signal's reason after a stop.
   */
  async takeTurn(): Promise<void> {
    await this.waitForTurn();
    await this.parts.beforeRequest();
    this.waitFrom(this.parts.api.intervalMs);
  }

  /**
   * Puts the next turn off after a trouble of such a request, as after one of our own.
   *
   * @param retryAfter - the header `Retry-After` of its answer; `null` without one.
   */
  holdBack(retryAfter: string | null): void {
    const { failureWaitMs, intervalMs } = this.parts.api;
    const headers = new Map(retryAfter === null ? [] : [['retry-after', retryAfter]]);
    this.waitFrom(
      Math.max(
        resolveBusyWaitMs(Object.fromEntries(headers), this.nowMs, failureWaitMs),
        intervalMs,
      ),
    );
  }

  private get nowMs(): number {
    return this.parts.clock.now().getTime();
  }

  /** Makes sure that a list goes on. @returns the answer. */
  private takeAnswer(
    path: string,
    answer: ISourceAnswer,
    idsBefore: string | undefined,
  ): ISourceAnswer {
    const page = readListPage(path, answer.document);
    if (page === null) return answer;
    if (isRepeatedPage(this.lastPage, page, idsBefore)) this.refuseEndless(path);
    this.lastPage = page;
    return { ...answer, lastIds: page.ids };
  }

  private refuseEndless(path: string): never {
    throw new SourceUnreadableException(
      this.parts.api.source,
      ...([SourceProblem.listEndless, path, 200] as const),
    );
  }

  /** Settles that nothing is asked for some time from now. */
  private waitFrom(durationMs: number): void {
    this.waitMs = durationMs;
    this.nextRequestAtMs = this.nowMs + durationMs;
  }

  /** Waits until the next request may be made. */
  private async waitForTurn(): Promise<void> {
    const { beforeRequest, pause, signal } = this.parts;
    // A clock that is set back meanwhile makes no wait longer than it was to be.
    let leftMs = Math.min(this.nextRequestAtMs - this.nowMs, this.waitMs);
    while (leftMs > 0) {
      await pause(Math.min(leftMs, longestPauseMs), signal);
      signal.throwIfAborted();
      leftMs -= longestPauseMs;
      if (leftMs > 0) await beforeRequest();
    }
    signal.throwIfAborted();
  }

  /** Makes one request, when its time has come. */
  private async request(path: string): Promise<IMonitorHttpExchange> {
    const { api, apiKey, httpRequester, signal } = this.parts;
    await this.takeTurn();
    const exchange = await httpRequester.send(
      {
        method: 'GET',
        url: `${api.baseUrl}${path}`,
        headers: {
          authorization: api.toAuthorization(apiKey),
          accept: 'application/json',
          'user-agent': api.userAgent,
        },
        body: null,
        timeoutMs: api.timeoutMs,
        allowedHosts: [],
      },
      signal,
    );
    signal.throwIfAborted();
    const spentWaitMs = resolveSpentWaitMs(exchange.headers, this.nowMs);
    if (spentWaitMs > api.intervalMs) this.waitFrom(spentWaitMs);
    return exchange;
  }
}

/** @returns the trouble of an answer that is worth asking for again; `null` for any other. */
function findPassingTrouble(
  { busyStatuses }: ISourceApi,
  { failure, status }: IMonitorHttpExchange,
): SourceProblem | null {
  if (busyStatuses.includes(status)) return SourceProblem.tooBusy;
  return failure !== null || status >= 500 ? SourceProblem.noAnswer : null;
}

/** @returns the answer; throws when it is about the key, or no JSON. */
function toAnswer(
  source: ImportSource,
  path: string,
  { body, status }: IMonitorHttpExchange,
): ISourceAnswer {
  if (status === unauthorizedStatus) {
    throw new SourceUnreadableException(source, SourceProblem.keyRefused, path, status);
  }
  try {
    return { status, document: JSON.parse(new TextDecoder().decode(body)) as JsonValue };
  } catch {
    throw new SourceUnreadableException(source, SourceProblem.answerUnknown, path, status);
  }
}
