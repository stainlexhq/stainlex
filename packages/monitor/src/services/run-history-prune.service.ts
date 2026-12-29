import type { IDiagnostic } from '@stainlex/diagnostics';

import { checkDaysKept } from '../constants/check-day.constant.js';
import { historyUnwritableCode, utcDayLength } from '../constants/run-history.constant.js';
import type { IRunHistoryScope } from '../interfaces/i-run-history-scope.js';
import type { IRunHistorySummaryRead } from '../interfaces/i-run-history-summary-read.js';
import { RunHistoryWarningService } from './run-history-warning.service.js';

/** The oldest of `kept` whole UTC days that end with the day of `now`, `yyyy-mm-dd`. */
function readOldestKept(now: Date, kept: number): string {
  const oldest = new Date(now);
  oldest.setUTCDate(oldest.getUTCDate() - (kept - 1));
  return oldest.toISOString().slice(0, utcDayLength);
}

/**
 * Deletes a location's old history once a day (F48 M17, design §4.6, G-5 (a)).
 */
export class RunHistoryPruneService {
  private readonly warnings = new RunHistoryWarningService();

  /**
   * Prunes the location's old history on the first run of each UTC day: when the summary this run read was last written
   * on an earlier UTC day, or is missing. A summary that could not be reached says nothing about the day, so nothing is
   * pruned, nor is anything while the run's checks still go: its last write prunes. The oldest day whose run records are
   * kept is `keepDays - 1` days before today; daily files are kept `checkDaysKept` days whatever `keepDays` says (F50,
   * appendix 2 §G). Today counts in both.
   *
   * @param location - the run's location.
   * @param read - the summary as it was before the run.
   * @param scope - the store, the retention and the clock.
   * @returns one `Monitor/HistoryUnwritable` Warning when the prune fails, else none; never rejects.
   */
  async pruneOnFirstRunOfDay(
    location: string,
    read: IRunHistorySummaryRead,
    scope: IRunHistoryScope,
  ): Promise<IDiagnostic[]> {
    const now = scope.clock.now();
    const today = now.toISOString().slice(0, utcDayLength);
    const isPrunedToday = read.summary?.updatedAt.slice(0, utcDayLength) === today;
    if (scope.partialSignal !== undefined || read.isAccessFailure || isPrunedToday) {
      return [];
    }
    try {
      await scope.store.prune(
        location,
        readOldestKept(now, scope.keepDays),
        scope.failureDetailKept,
        readOldestKept(now, checkDaysKept),
      );
      return [];
    } catch (error) {
      const cause = error instanceof Error ? error.message : String(error);
      const message = `The old run history cannot be pruned: ${cause}.`;
      return [this.warnings.build(historyUnwritableCode, message, scope)];
    }
  }
}
