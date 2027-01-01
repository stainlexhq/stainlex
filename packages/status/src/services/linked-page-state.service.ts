import type { IClock } from '@stainlex/writer-kit';

import { linkedPageLimits } from '../constants/linked-page-limits.constant.js';
import { LinkedPageState } from '../enums/linked-page-state.enum.js';
import type { ILinkedPageRead } from '../interfaces/i-linked-page-read.js';
import type { ILinkedPageShown } from '../interfaces/i-linked-page-shown.js';

/** What of the reads decides. */
type DecidingRead = Pick<ILinkedPageRead, 'state' | 'stateSince' | 'readAt'>;

/** What a line that was never tried has. */
const neverRead: DecidingRead = {
  state: null,
  stateSince: null,
  readAt: null,
};

/**
 * Says what the page shows of a line of its list at this moment (F50, hub design H4.1 and H5).
 *
 * @remarks
 * `unknown` is never written by the reader: it is worked out here from the time of the last good read, so a reader that
 * hangs, dies or is never started still ends in "No information" and never in the last green tick.
 */
export class LinkedPageStateService {
  /** @param clock - the present time. */
  constructor(private readonly clock: IClock) {}

  /**
   * Works out what to show.
   *
   * @param isRead - whether the line's state is read at all; `false` for a link without a state.
   * @param read - what the reads found of the line; `undefined` while it has not been tried.
   * @returns the state with the time it began and, for `unknown`, what the page said before. A page that has had no good read
   *   for five minutes, or none ever, is `unknown`.
   */
  resolve(isRead: boolean, read: DecidingRead | undefined): ILinkedPageShown {
    if (!isRead) return { state: null, sinceMs: null, stateBefore: null };
    const { state, stateSince, readAt } = read ?? neverRead;
    if (state !== null && this.isAnswering(readAt)) {
      return { state, sinceMs: stateSince, stateBefore: null };
    }
    return { state: LinkedPageState.unknown, sinceMs: readAt, stateBefore: state };
  }

  /** @returns whether the last good read, if there was one, is less than five minutes old and not from further ahead than the clock's tolerance. */
  private isAnswering(readAt: number | null): boolean {
    if (readAt === null) return false;
    const age = this.clock.now().getTime() - readAt;
    return age < linkedPageLimits.unknownAfterMs && age >= -linkedPageLimits.clockAheadToleranceMs;
  }
}
