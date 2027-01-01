import { type ILinkedPageRead, readLinkedSummary } from '@stainlex/status';
import type { IClock } from '@stainlex/writer-kit';

import { linkedPageReading } from '../constants/linked-page-reading.constant.js';
import { linkedPageWords } from '../constants/linked-page-words.constant.js';
import { GuardedFetchFailedException } from '../exceptions/guarded-fetch-failed.exception.js';
import type { IGuardedAnswer } from '../interfaces/i-guarded-answer.js';
import type { ILinkedPageAnswer } from '../interfaces/i-linked-page-answer.js';
import type { ReadLinkedFile } from '../interfaces/i-linked-page-file.js';
import type { IGuardedFetch } from '../ports/guarded-fetch.port.js';
import { LinkedPageLiveFileService } from './linked-page-live-file.service.js';

const { longestWaitMs, maxAnswerBytes, maxEntityTagLength, pageTimeoutMs } = linkedPageReading;

/** The statuses that `Retry-After` belongs to. */
const waitStatuses = [429, 503];

/**
 * Asks one listed status page for its state (F50, hub design H4.1 and H4.3).
 *
 * @remarks
 * A page that is dead, slow, hostile or no status page is an answer with a `problem`, never a rejection. The problem is a
 * sentence of ours.
 */
export class LinkedPageReaderService {
  private readonly liveFiles: LinkedPageLiveFileService;

  /**
   * @param guardedFetch - calls the page.
   * @param clock - the only source of now.
   */
  constructor(
    private readonly guardedFetch: IGuardedFetch,
    private readonly clock: IClock,
  ) {
    this.liveFiles = new LinkedPageLiveFileService(clock);
  }

  /**
   * Reads a page once.
   *
   * @param url - the page's address: `https://` and a host.
   * @param previous - what the last reads left; `undefined` for a page that was never tried.
   * @returns what it says of itself, or why it says nothing.
   */
  async read(url: string, previous: ILinkedPageRead | undefined): Promise<ILinkedPageAnswer> {
    try {
      return await this.readState(this.createFileReader(url), previous);
    } catch (error) {
      if (!(error instanceof GuardedFetchFailedException)) throw error;
      return toFailure(linkedPageWords.fetchProblems[error.problem], previous);
    }
  }

  /** Reads the files of a page that its state follows from; rejects when the first cannot be fetched. */
  private async readState(
    readFile: ReadLinkedFile,
    previous: ILinkedPageRead | undefined,
  ): Promise<ILinkedPageAnswer> {
    // A 304 brings no text to hold against `live.json`, so a page that may have that file is read in full.
    const known = this.liveFiles.isDue(previous) ? undefined : previous;
    const summary = await this.readSummary(readFile, known?.entityTag);
    if (summary.status === 304 && typeof known?.entityTag === 'string') {
      const { state, entityTag } = known;
      return { state, entityTag, problem: null, isLiveFileThere: false, retryAtMs: null };
    }
    if (summary.status !== 200) return this.toRefusal(summary, previous);
    const live = await this.liveFiles.read(readFile, previous);
    const summaryText = new TextDecoder().decode(summary.body);
    const { state, failure } = readLinkedSummary(
      summaryText,
      live.text,
      this.clock.now().getTime(),
    );
    const { isLiveFileThere } = live;
    return failure === null
      ? { state, problem: null, isLiveFileThere, entityTag: toKeptTag(summary), retryAtMs: null }
      : { ...toFailure(linkedPageWords.readFailures[failure], previous), isLiveFileThere };
  }

  /** @returns the answer of a page that serves no summary now, with the time that it wants to be left alone. */
  private toRefusal(
    summary: IGuardedAnswer,
    previous: ILinkedPageRead | undefined,
  ): ILinkedPageAnswer {
    const retryAtMs = this.findRetryAtMs(summary);
    const { comeBackLater, noState } = linkedPageWords;
    return { ...toFailure(retryAtMs === null ? noState : comeBackLater, previous), retryAtMs };
  }

  /** @returns what reads the files of a page, which share its time among them. */
  private createFileReader(url: string): ReadLinkedFile {
    const startMs = this.clock.now().getTime();
    return (path, entityTag) => {
      const leftMs = startMs + pageTimeoutMs - this.clock.now().getTime();
      return this.guardedFetch.fetch({
        address: `${url}${path}`,
        maxBytes: maxAnswerBytes,
        // A clock that is set meanwhile makes no file's time longer than a page's.
        timeoutMs: Math.min(pageTimeoutMs, Math.max(1, leftMs)),
        ...(entityTag === undefined ? {} : { entityTag }),
      });
    };
  }

  /** Reads `summary.json`, or `status.json` where there is none. The tag of the second is not kept: the first is asked with it. */
  private async readSummary(
    readFile: ReadLinkedFile,
    entityTag: string | null | undefined,
  ): Promise<IGuardedAnswer> {
    const summary = await readFile('/api/v2/summary.json', entityTag ?? undefined);
    return summary.status === 404
      ? { ...(await readFile('/api/v2/status.json')), entityTag: null }
      : summary;
  }

  /** @returns when a page that is too busy wants to be asked again, ten minutes away at most; `null` when it does not say. */
  private findRetryAtMs({ status, retryAfter }: IGuardedAnswer): number | null {
    if (!waitStatuses.includes(status) || retryAfter === null) return null;
    const nowMs = this.clock.now().getTime();
    const wantedMs = /^\d+$/.test(retryAfter)
      ? nowMs + Number(retryAfter) * 1_000
      : Date.parse(retryAfter);
    return wantedMs > nowMs ? Math.min(wantedMs, nowMs + longestWaitMs) : null;
  }
}

/** @returns the answer of a page that gave no state. Its tag is not kept: a later 304 would look like the state from before. */
function toFailure(problem: string, previous: ILinkedPageRead | undefined): ILinkedPageAnswer {
  const flag = previous?.isLiveFileThere ?? null;
  const isLiveFileThere = flag === null ? null : flag === 1;
  return { state: null, problem, isLiveFileThere, entityTag: null, retryAtMs: null };
}

/** @returns the entity tag, if it is of a sensible length. */
function toKeptTag({ entityTag }: IGuardedAnswer): string | null {
  return entityTag !== null && entityTag.length <= maxEntityTagLength ? entityTag : null;
}
