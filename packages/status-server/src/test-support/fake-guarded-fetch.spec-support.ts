import { statuspageSummary } from '../../../status/src/test-support/linked-answers.spec-support.js';
import { GuardedFetchProblem } from '../enums/guarded-fetch-problem.enum.js';
import { GuardedFetchFailedException } from '../exceptions/guarded-fetch-failed.exception.js';
import type { IGuardedAnswer } from '../interfaces/i-guarded-answer.js';
import type { IGuardedRequest } from '../interfaces/i-guarded-request.js';
import type { IGuardedFetch } from '../ports/guarded-fetch.port.js';

/** What a host does with a request: a part of an answer over an empty 200, a refusal, or silence until the time is over. */
export type HostAnswer = Partial<Omit<IGuardedAnswer, 'body'>> & { text?: string };

/** How a host behaves: by the path that is asked for. */
export type HostRule = (path: string) => HostAnswer | GuardedFetchProblem;

/** A Statuspage that is well: it has a summary and nothing else. */
export const wellPage: HostRule = (path) =>
  path === '/api/v2/summary.json' ? { text: statuspageSummary } : { status: 404 };

/** A host that takes the connection and never answers. */
export const deadPage: HostRule = () => GuardedFetchProblem.timedOut;

/** Answers for the hosts of other status pages, and keeps the calls. No call leaves the process. */
export class FakeGuardedFetch implements IGuardedFetch {
  readonly requests: IGuardedRequest[] = [];

  /** What each host does; one that is not here is a page that is well. */
  readonly rules = new Map<string, HostRule>();

  /** How long an answer takes. */
  latencyMs = 0;

  /** The most calls that were under way at once. */
  mostAtOnce = 0;

  private underWay = 0;

  /** @returns the hosts that were asked, in order, each once. */
  get hosts(): string[] {
    return [...new Set(this.requests.map(({ address }) => new URL(address).hostname))];
  }

  /** @inheritdoc */
  async fetch(request: IGuardedRequest): Promise<IGuardedAnswer> {
    this.requests.push(request);
    const url = URL.parse(request.address);
    // As the real one does with a text that is no address.
    if (url === null) throw new GuardedFetchFailedException(GuardedFetchProblem.addressNotAllowed);
    this.underWay += 1;
    this.mostAtOnce = Math.max(this.mostAtOnce, this.underWay);
    const { hostname, pathname } = url;
    const answer = (this.rules.get(hostname) ?? wellPage)(pathname);
    try {
      if (answer === GuardedFetchProblem.timedOut) await this.wait(request.timeoutMs);
      else if (this.latencyMs > 0) await this.wait(this.latencyMs);
    } finally {
      this.underWay -= 1;
    }
    if (typeof answer === 'string') throw new GuardedFetchFailedException(answer);
    const { text = '', ...rest } = answer;
    return {
      ...{ address: request.address, status: 200, entityTag: null, retryAfter: null },
      ...rest,
      body: new TextEncoder().encode(text),
    };
  }

  private wait(durationMs: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, durationMs));
  }
}
