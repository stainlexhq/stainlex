import { componentTextLimits } from '../constants/component-text-limits.constant.js';
import type { IGuardedAnswer } from '../interfaces/i-guarded-answer.js';
import type { IGuardedRequest } from '../interfaces/i-guarded-request.js';
import type { IPageIdentity, ISummaryWithPage } from '../interfaces/i-summary-with-page.js';
import type { IGuardedFetch } from '../ports/guarded-fetch.port.js';

/** The files that say what a page is called; the last one that was asked for is the one that counts. */
const summaryPath = '/api/v2/';

/** What a name of another page may not bring along: line breaks, and marks that turn the direction of our own text. */
const unwantedInName = /[\p{Cc}\s\u200E\u200F\u202A-\u202E\u2066-\u2069]+/gu;

/**
 * Calls one page for `LinkedPageReaderService`, and keeps the summary that came (F50, hub design H7): the reader passes no
 * word of it on, and a look-up needs the page's name.
 */
export class LinkedPageSummaryKeeperService implements IGuardedFetch {
  private summary: IGuardedAnswer | null = null;

  /** @param guardedFetch - calls the page. */
  constructor(private readonly guardedFetch: IGuardedFetch) {}

  /** @inheritdoc */
  async fetch(request: IGuardedRequest): Promise<IGuardedAnswer> {
    const answer = await this.guardedFetch.fetch(request);
    if (new URL(request.address).pathname.startsWith(summaryPath)) this.summary = answer;
    return answer;
  }

  /** @returns the address at the end of the redirects; the one asked for when nothing answered, or no host has the files. */
  findReachedUrl(url: string): string {
    const reached = this.summary === null ? null : new URL(this.summary.address);
    return reached?.pathname.startsWith(summaryPath) === true ? reached.origin : url;
  }

  /** @returns what the page calls itself, and its id; `null` for each that it does not say. */
  readPage(): IPageIdentity {
    try {
      const text = new TextDecoder().decode(this.summary?.body);
      const { page } = (JSON.parse(text) ?? {}) as ISummaryWithPage;
      const { id, name } = page ?? {};
      return { id: typeof id === 'string' ? id : null, name: toPlainName(name) };
    } catch {
      return { id: null, name: null };
    }
  }
}

/** @returns a name in one line, of the length a line may have; `null` when nothing of it is left. */
function toPlainName(name: unknown): string | null {
  if (typeof name !== 'string') return null;
  const plain = name
    .slice(0, 2 * componentTextLimits.name)
    .replace(unwantedInName, ' ')
    .trim()
    .slice(0, componentTextLimits.name);
  return plain === '' ? null : plain;
}
