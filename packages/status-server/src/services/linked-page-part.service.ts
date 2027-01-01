import { type IStatusStore, LeaseName, type LinkedPageService } from '@stainlex/status';
import type { IClock } from '@stainlex/writer-kit';

import { linkedPageReading } from '../constants/linked-page-reading.constant.js';
import { ServerJob } from '../enums/server-job.enum.js';
import type { ILinkedPageTurn, IListedPage } from '../interfaces/i-linked-page-turn.js';
import type { ITickPart } from '../interfaces/i-tick-part.js';
import { toLinkedPageReadWrite } from './linked-page-read-write.function.js';
import type { LinkedPageReaderService } from './linked-page-reader.service.js';
import { listReadPages } from './list-read-pages.function.js';
import { readPage } from './read-page.function.js';

const { longestWaitMs, pagesAtOnce, turnTimeoutMs } = linkedPageReading;

/** @returns whether the last try of a line gave its state. */
function hasAnswered({ read }: IListedPage): boolean {
  return read?.problem === null;
}

/**
 * Puts the lines that answered last time first, so that dead ones cannot take the time of the others. Of each kind the one
 * that has waited longest comes first, so that every line gets its turn when there is no time for all.
 */
function compareTurns(left: IListedPage, right: IListedPage): number {
  const isLeftFirst = hasAnswered(left);
  if (isLeftFirst !== hasAnswered(right)) return isLeftFirst ? -1 : 1;
  return (left.read?.triedAt ?? 0) - (right.read?.triedAt ?? 0);
}

/**
 * Reads the listed status pages once a minute, and keeps what each says of itself (F50, hub design H4.1).
 *
 * @remarks
 * A page that does not answer is no failure of this part. It is never written down as unknown either: that is worked out
 * from the last good read wherever it is shown, so it is also right when this part does not run.
 */
export class LinkedPagePartService implements ITickPart {
  readonly leaseName = LeaseName.linkedPages;

  readonly configPart = ServerJob.linkedPages;

  /**
   * @param store - holds the list and what was read.
   * @param linkedPages - lists both.
   * @param pageReader - asks one page.
   * @param clock - the only source of now.
   */
  constructor(
    private readonly store: IStatusStore,
    private readonly linkedPages: Pick<LinkedPageService, 'list' | 'listReads'>,
    private readonly pageReader: Pick<LinkedPageReaderService, 'read'>,
    private readonly clock: IClock,
  ) {}

  /** Reads as many as the time allows, once each. Before the set-up there is no page, and nothing to do. */
  async run(): Promise<void> {
    const page = await readPage(this.store.reader);
    if (page === null) return;
    const listed = await listReadPages(this.linkedPages, page.id);
    const due = listed.filter((one) => !this.isWaiting(one));
    if (due.length === 0) return;
    const { faults, tried } = await this.readInTurn(due.sort(compareTurns));
    if (tried.length > 0) {
      await this.store.outsideWrites.write(tried.map(toLinkedPageReadWrite));
    }
    if (faults.length > 0) throw faults[0];
  }

  /** Keeps nothing: the log and the team have it, and the states turn unknown by themselves. */
  noteFailure(): Promise<void> {
    return Promise.resolve();
  }

  /** @returns whether the page asked to be left alone until later. A time that is too far away is of a wrong clock. */
  private isWaiting({ read }: IListedPage): boolean {
    const waitMs = (read?.retryAt ?? 0) - this.clock.now().getTime();
    return waitMs > 0 && waitMs <= longestWaitMs;
  }

  /** Reads some lines at the same time, one after the other each, until all are read or the time is over. */
  private async readInTurn(waiting: IListedPage[]): Promise<ILinkedPageTurn> {
    const turn: ILinkedPageTurn = { waiting, tried: [], faults: [], isOver: false };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeIsOver = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, turnTimeoutMs);
    });
    const readers = Array.from({ length: pagesAtOnce }, () => this.readWaiting(turn));
    await Promise.race([Promise.all(readers), timeIsOver]);
    clearTimeout(timer);
    turn.isOver = true;
    return turn;
  }

  /** Reads one waiting line after the other. What comes after the time is over is not looked at any more. */
  private async readWaiting(turn: ILinkedPageTurn): Promise<void> {
    while (!turn.isOver) {
      const next = turn.waiting.shift();
      if (next === undefined) return;
      try {
        const answer = await this.pageReader.read(next.line.url, next.read);
        turn.tried.push({ ...next, answer, triedAtMs: this.clock.now().getTime() });
      } catch (error) {
        turn.faults.push(error);
      }
    }
  }
}
