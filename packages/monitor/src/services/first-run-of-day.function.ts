import { utcDayLength } from '../constants/run-history.constant.js';
import type { IRunHistoryScope } from '../interfaces/i-run-history-scope.js';
import type { IRunHistorySummaryRead } from '../interfaces/i-run-history-summary-read.js';

/**
 * Whether this is the last write of a location's first run of the UTC day (F48 M17, design §4.6): the one that prunes,
 * and that says what needs saying once a day.
 *
 * @param read - the location's summary as it was before the run; `null` when it was not read.
 * @param scope - the clock, and whether the run's checks still go.
 * @returns `true` when that summary was last written on an earlier UTC day or is missing; `false` for one that could not
 *   be reached, which says nothing about the day.
 */
export function isFirstRunOfDay(
  read: IRunHistorySummaryRead | null,
  { clock, partialSignal }: Pick<IRunHistoryScope, 'clock' | 'partialSignal'>,
): boolean {
  if (partialSignal !== undefined || read === null || read.isAccessFailure) {
    return false;
  }
  const today = clock.now().toISOString().slice(0, utcDayLength);
  return read.summary?.updatedAt.slice(0, utcDayLength) !== today;
}
