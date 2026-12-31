import type { IMonitorHttpExchange } from '@stainlex/monitor';

import type { ImportSource } from '../enums/import-source.enum.js';
import { SourceProblem } from '../enums/source-problem.enum.js';
import { SourceUnreadableException } from '../exceptions/source-unreadable.exception.js';
import type { JsonValue } from '../interfaces/i-json-value.js';
import type { ISourceApi } from '../interfaces/i-source-api.js';
import type {
  ISourceAnswer,
  ISourceApiClientParts,
} from '../interfaces/i-source-api-client-parts.js';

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
 */
export class SourceApiClient {
  /** Before then nothing is asked. */
  private nextRequestAtMs: number;

  /** @param parts - the service, its key, and what the client works with. */
  constructor(private readonly parts: ISourceApiClientParts) {
    // An import that was stopped a moment ago may just have asked something.
    this.nextRequestAtMs = this.nowMs + parts.api.intervalMs;
  }

  /**
   * Reads one thing.
   *
   * @param path - what, below the address of the API. It must hold no secret.
   * @returns the answer: 200, or a refusal that is about this one thing. Rejects with the signal's reason after a stop.
   * @throws {SourceUnreadableException} when the key is refused, or the trouble does not pass.
   */
  async read(path: string): Promise<ISourceAnswer> {
    const { busyWaitMs, failureWaitMs, source, triesAtMost } = this.parts.api;
    for (let tryNumber = 1; ; tryNumber += 1) {
      const exchange = await this.request(path);
      const trouble = findPassingTrouble(this.parts.api, exchange);
      if (trouble === null) return toAnswer(source, path, exchange);
      if (tryNumber === triesAtMost) {
        throw new SourceUnreadableException(source, trouble, path, exchange.status);
      }
      const waitMs = trouble === SourceProblem.tooBusy ? busyWaitMs : failureWaitMs;
      this.nextRequestAtMs = this.nowMs + waitMs;
    }
  }

  private get nowMs(): number {
    return this.parts.clock.now().getTime();
  }

  /** Makes one request, when its time has come. */
  private async request(path: string): Promise<IMonitorHttpExchange> {
    const { api, apiKey, beforeRequest, httpRequester, pause, signal } = this.parts;
    // A clock that is set back meanwhile makes no wait longer than the longest.
    const waitMs = Math.min(this.nextRequestAtMs - this.nowMs, api.busyWaitMs);
    if (waitMs > 0) await pause(waitMs, signal);
    signal.throwIfAborted();
    await beforeRequest();
    this.nextRequestAtMs = this.nowMs + api.intervalMs;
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
