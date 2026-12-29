import type { IRunHistorySummary } from '../interfaces/i-run-history-summary.js';

/**
 * Which summary the days a summary holds were last changed in (F50, appendix 2 §G): the mark a daily file keeps of the
 * figures that were moved into it, so that they are moved once.
 *
 * @param summary - the summary.
 * @returns the `updatedAt` of the summary that last changed them.
 */
export function readDaysUpdatedAt({ daysUpdatedAt, updatedAt }: IRunHistorySummary): string {
  return daysUpdatedAt ?? updatedAt;
}
