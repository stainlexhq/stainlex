import type { IMonitorHttpExchange } from '@stainlex/monitor';

import { statuspageApi } from '../constants/statuspage-api.constant.js';
import { StatuspageProblem } from '../enums/statuspage-problem.enum.js';
import { StatuspageUnreadableException } from '../exceptions/statuspage-unreadable.exception.js';
import type { JsonValue } from '../interfaces/i-json-value.js';
import type {
  IStatuspageAnswer,
  IStatuspageClientParts,
} from '../interfaces/i-statuspage-client-parts.js';

const { baseUrl, busyStatuses, busyWaitMs, failureWaitMs, intervalMs, timeoutMs, triesAtMost } =
  statuspageApi;

/** The status of a wrong key, of a missing one, and as far as we know of one that has ended. */
const unauthorizedStatus = 401;

/**
 * Reads Statuspage's API, slowly: the only door of an import to it (F50, design part 3 §13 and §15, X-7).
 *
 * @remarks
 * It calls one fixed host, follows no redirect to another, and can only read. The key goes into one header. It is in no error
 * and no log, and neither is what came back, which may hold addresses. After too many requests, or a failure that may pass, it
 * waits and asks again, five times in all.
 */
export class StatuspageClient {
  /** Before then nothing is asked. */
  private nextRequestAtMs: number;

  /** @param parts - the key, and what the client works with. */
  constructor(private readonly parts: IStatuspageClientParts) {
    // An import that was stopped a moment ago may just have asked something.
    this.nextRequestAtMs = this.nowMs + intervalMs;
  }

  /**
   * Reads one thing.
   *
   * @param path - what, below the address of the API. It must hold no secret.
   * @returns the answer: 200, or a refusal that is about this one thing. Rejects with the signal's reason after a stop.
   * @throws {StatuspageUnreadableException} when the key is refused, or the trouble does not pass.
   */
  async read(path: string): Promise<IStatuspageAnswer> {
    for (let tryNumber = 1; ; tryNumber += 1) {
      const exchange = await this.request(path);
      const trouble = findPassingTrouble(exchange);
      if (trouble === null) return toAnswer(path, exchange);
      if (tryNumber === triesAtMost) {
        throw new StatuspageUnreadableException(trouble, path, exchange.status);
      }
      const waitMs = trouble === StatuspageProblem.tooBusy ? busyWaitMs : failureWaitMs;
      this.nextRequestAtMs = this.nowMs + waitMs;
    }
  }

  private get nowMs(): number {
    return this.parts.clock.now().getTime();
  }

  /** Makes one request, when its time has come. */
  private async request(path: string): Promise<IMonitorHttpExchange> {
    const { apiKey, beforeRequest, httpRequester, pause, signal } = this.parts;
    // A clock that is set back meanwhile makes no wait longer than the longest.
    const waitMs = Math.min(this.nextRequestAtMs - this.nowMs, busyWaitMs);
    if (waitMs > 0) await pause(waitMs, signal);
    signal.throwIfAborted();
    await beforeRequest();
    this.nextRequestAtMs = this.nowMs + intervalMs;
    const exchange = await httpRequester.send(
      {
        method: 'GET',
        url: `${baseUrl}${path}`,
        headers: {
          authorization: `OAuth ${apiKey}`,
          accept: 'application/json',
          'user-agent': statuspageApi.userAgent,
        },
        body: null,
        timeoutMs,
        allowedHosts: [],
      },
      signal,
    );
    signal.throwIfAborted();
    return exchange;
  }
}

/** @returns the trouble of an answer that is worth asking for again; `null` for any other. */
function findPassingTrouble({ failure, status }: IMonitorHttpExchange): StatuspageProblem | null {
  if (busyStatuses.includes(status)) return StatuspageProblem.tooBusy;
  return failure !== null || status >= 500 ? StatuspageProblem.noAnswer : null;
}

/** @returns the answer; throws when it is about the key, or no JSON. */
function toAnswer(path: string, { body, status }: IMonitorHttpExchange): IStatuspageAnswer {
  if (status === unauthorizedStatus) {
    throw new StatuspageUnreadableException(StatuspageProblem.keyRefused, path, status);
  }
  try {
    return { status, document: JSON.parse(new TextDecoder().decode(body)) as JsonValue };
  } catch {
    throw new StatuspageUnreadableException(StatuspageProblem.answerUnknown, path, status);
  }
}
