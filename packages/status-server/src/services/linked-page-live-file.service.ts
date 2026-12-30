import type { ILinkedPageRead } from '@stainlex/status';
import type { IClock } from '@stainlex/writer-kit';

import { GuardedFetchProblem } from '../enums/guarded-fetch-problem.enum.js';
import { GuardedFetchFailedException } from '../exceptions/guarded-fetch-failed.exception.js';
import type { IGuardedAnswer } from '../interfaces/i-guarded-answer.js';
import type { ILiveFileRead, ReadLinkedFile } from '../interfaces/i-linked-page-file.js';
import { parseLiveDocument } from './parse-live-document.function.js';

const dayMs = 24 * 60 * 60_000;

/** What a page without a `live.json` gives. */
const noLiveFile: ILiveFileRead = { text: null, isLiveFileThere: false };

/** @returns whether an answer, or the lack of one, says nothing about whether the page has the file. */
function isUndecided(answer: IGuardedAnswer | GuardedFetchProblem): boolean {
  return typeof answer === 'string'
    ? answer !== GuardedFetchProblem.answerTooLarge
    : answer.status === 429 || answer.status >= 500;
}

/**
 * Reads the `live.json` of a listed status page, which every stainlex page has and no other (F50, hub design H4.3).
 *
 * @remarks
 * Where it was, or where nobody can say whether there is one, a file that cannot be read counts as an old one, so that no green
 * state is believed. Only the first look of a day can find that a page is no stainlex page any more.
 */
export class LinkedPageLiveFileService {
  /** @param clock - the only source of now. */
  constructor(private readonly clock: IClock) {}

  /**
   * Says whether the file is asked for: every time where it is, or where that is not known, and else once a day.
   *
   * @param previous - what the last reads left; `undefined` for a page that was never tried.
   * @returns whether it is due.
   */
  isDue(previous: ILinkedPageRead | undefined): boolean {
    return previous?.isLiveFileThere !== 0 || this.isAnotherDay(previous);
  }

  /**
   * Reads the file if it is due.
   *
   * @param readFile - reads a file of the page.
   * @param previous - what the last reads left.
   * @returns its text, and whether it is there; a file that cannot be fetched rejects nothing.
   */
  async read(
    readFile: ReadLinkedFile,
    previous: ILinkedPageRead | undefined,
  ): Promise<ILiveFileRead> {
    if (!this.isDue(previous)) return noLiveFile;
    const answer = await this.fetch(readFile);
    if (typeof answer !== 'string' && answer.status === 200) {
      const text = new TextDecoder().decode(answer.body);
      if (parseLiveDocument(text) !== null) return { text, isLiveFileThere: true };
    }
    return this.judgeAbsence(answer, previous);
  }

  /** @returns what it means that no `live.json` came. */
  private judgeAbsence(
    answer: IGuardedAnswer | GuardedFetchProblem,
    previous: ILinkedPageRead | undefined,
  ): ILiveFileRead {
    const wasThere = previous?.isLiveFileThere === 1;
    const isMissing = !isUndecided(answer) && !(wasThere && !this.isAnotherDay(previous));
    if (isMissing || previous?.isLiveFileThere === 0) return noLiveFile;
    return { text: '', isLiveFileThere: wasThere ? true : null };
  }

  /** @returns the answer, or why there is none. */
  private async fetch(readFile: ReadLinkedFile): Promise<IGuardedAnswer | GuardedFetchProblem> {
    try {
      return await readFile('/live.json');
    } catch (error) {
      if (error instanceof GuardedFetchFailedException) return error.problem;
      throw error;
    }
  }

  /** @returns whether the last try was on another day, in UTC, or there was none. */
  private isAnotherDay(previous: ILinkedPageRead | undefined): boolean {
    const toDay = (atMs: number): number => Math.floor(atMs / dayMs);
    return previous === undefined || toDay(previous.triedAt) !== toDay(this.clock.now().getTime());
  }
}
