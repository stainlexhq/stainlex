import type { JsonValue } from '@stainlex/config';
import type {
  IHttpRequester,
  IMonitorHttpExchange,
  IMonitorHttpRequest,
  ITimer,
} from '@stainlex/monitor';

/** The key every spec uses; it must appear in no message and in no request except the `x-api-key` header. */
export const sentinelApiKey = 'PMAK-sentinel-0123456789';

/** One scripted answer: a status, headers and a JSON body. */
export interface IScriptedAnswer {
  status: number;
  headers?: Record<string, string>;
  json?: JsonValue;
}

/** Builds the exchange for an answer. */
function toExchange(answer: IScriptedAnswer): IMonitorHttpExchange {
  return {
    status: answer.status,
    headers: answer.headers ?? {},
    body: new TextEncoder().encode(JSON.stringify(answer.json ?? {})),
    timeMs: 1,
    failure: null,
  };
}

/** An in-memory requester: answers in order, repeating the last one, and records every request it was given. */
export class ScriptedRequester implements IHttpRequester {
  readonly requests: IMonitorHttpRequest[] = [];

  private next = 0;

  /**
   * @param answers - the answers, in order; the last repeats.
   */
  constructor(private readonly answers: IScriptedAnswer[]) {}

  send(request: IMonitorHttpRequest): Promise<IMonitorHttpExchange> {
    this.requests.push(request);
    const answer = this.answers[Math.min(this.next, this.answers.length - 1)];
    this.next += 1;
    if (answer === undefined) {
      throw new Error('ScriptedRequester has no answers');
    }
    return Promise.resolve(toExchange(answer));
  }

  /**
   * @param index - the position of a request sent.
   * @returns that request.
   * @throws Error - when fewer requests were sent.
   */
  sentRequest(index: number): IMonitorHttpRequest {
    const request = this.requests[index];
    if (request === undefined) {
      throw new Error(`no request ${String(index)} was sent`);
    }
    return request;
  }
}

/** A timer that never sleeps and records each wait. */
export class RecordingTimer implements ITimer {
  readonly waits: number[] = [];

  wait(durationMs: number): Promise<void> {
    this.waits.push(durationMs);
    return Promise.resolve();
  }
}
