import type { IDiagnostic } from '@stainlex/diagnostics';

import {
  checkDaySchemaVersion,
  emptyCheckDay,
  summaryDaysMovedPerRun,
} from '../constants/check-day.constant.js';
import { utcDayLength } from '../constants/run-history.constant.js';
import type { ICheckDay } from '../interfaces/i-check-day.js';
import type { ICheckDayFigures } from '../interfaces/i-check-day-figures.js';
import type { IRunDaysOutcome } from '../interfaces/i-run-days-outcome.js';
import type { IRunHistoryRecord } from '../interfaces/i-run-history-record.js';
import type { IRunHistorySummary } from '../interfaces/i-run-history-summary.js';
import type { IRunHistoryWriteScope } from '../interfaces/i-run-history-write-scope.js';
import type { ISummaryDays } from '../interfaces/i-summary-days.js';
import { CheckDayService } from './check-day.service.js';
import { CheckDayWriteService } from './check-day-write.service.js';
import { isFirstRunOfDay } from './first-run-of-day.function.js';
import { RunHistoryWarningService } from './run-history-warning.service.js';
import { readDaysUpdatedAt } from './summary-days-mark.function.js';

/** The days of a summary that holds none. */
const noSummaryDays: ISummaryDays = { updatedAt: '', checksByDate: new Map() };

/**
 * Counts a run in its daily file and moves the days its location's summary still holds into theirs (F50, appendix 2 §G).
 *
 * @remarks
 * A summary holds days when a stainlex before F50 wrote it, or when D1 has no table for daily files yet. A day is moved
 * once: the file that takes it names the summary it came from (`movedFromSummaryAt`) in the same write, and the summary
 * drops it only after the store confirmed that write. So a run that stops in between leaves both, the file says that the
 * day is in it, and the next run only drops it. Nothing depends on the order the days are moved in, and at most
 * `summaryDaysMovedPerRun` older ones are moved a run, at its end, so a Worker stays inside its limits.
 */
export class SummaryDaysConversionService {
  private readonly days = new CheckDayService();

  private readonly dayWrites = new CheckDayWriteService();

  private readonly warnings = new RunHistoryWarningService();

  /**
   * Counts the run and moves what the summary holds.
   *
   * @param record - the run's record as it is now.
   * @param summary - the location's summary as it was before the run; `null` when there is none, or none was read.
   * @param scope - the history store, and what the run has written so far, which is brought up to date.
   * @returns the summary to fold the run into, and the Warnings raised.
   */
  async recordDays(
    record: IRunHistoryRecord,
    summary: IRunHistorySummary | null,
    scope: IRunHistoryWriteScope,
  ): Promise<IRunDaysOutcome> {
    const { location } = record;
    const date = record.startedAt.slice(0, utcDayLength);
    const held = this.readSummaryDays(summary);
    const run = await this.dayWrites.countRun(record, scope, (day) =>
      this.addSummaryDay(day, date, held),
    );
    if (run.unsupportedProblem !== null) {
      const message = `The daily figures stay in the run history summary, and none is lost: ${run.unsupportedProblem}.`;
      const isSaidNow = isFirstRunOfDay(scope.progress.summaryBefore, scope);
      const notes = isSaidNow ? [this.warnings.buildUpgradeNote(message, scope)] : [];
      return { summary, isCountedInSummary: true, warnings: notes };
    }
    if (!run.isWritten) {
      return { summary, isCountedInSummary: false, warnings: run.warnings };
    }
    const movedDates = new Set([date]);
    const isLastWrite = scope.partialSignal === undefined;
    const moveWarnings = isLastWrite
      ? await this.moveOlderDays(location, held, movedDates, scope)
      : [];
    return {
      summary: this.dropDays(summary, movedDates),
      isCountedInSummary: false,
      warnings: [...run.warnings, ...moveWarnings],
    };
  }

  /**
   * Reads the days a summary still holds.
   *
   * @param summary - the summary, or `null` for none.
   * @returns the days, and which summary they were last changed in.
   */
  readSummaryDays(summary: IRunHistorySummary | null): ISummaryDays {
    if (summary === null) {
      return noSummaryDays;
    }
    const checksByDate = new Map<string, Record<string, ICheckDayFigures>>();
    for (const { name, days } of summary.checks) {
      for (const day of days) {
        const checks = checksByDate.get(day.date) ?? {};
        checks[name] = this.days.mapToFigures(day);
        checksByDate.set(day.date, checks);
      }
    }
    return { updatedAt: readDaysUpdatedAt(summary), checksByDate };
  }

  /**
   * Adds what a summary holds of a day to its daily file, unless the file holds it already.
   *
   * @param day - the daily file as it is stored, or `null` when there is none.
   * @param date - the UTC day.
   * @param held - the days the summary holds.
   * @returns the day with the summary's figures in it once; `day` itself when nothing is to be added.
   */
  addSummaryDay(day: ICheckDay | null, date: string, held: ISummaryDays): ICheckDay | null {
    const checks = held.checksByDate.get(date);
    if (checks === undefined || day?.movedFromSummaryAt === held.updatedAt) {
      return day;
    }
    return {
      schemaVersion: checkDaySchemaVersion,
      countedRuns: day?.countedRuns ?? [],
      movedFromSummaryAt: held.updatedAt,
      checks: this.days.mergeChecks(day?.checks ?? {}, checks),
    };
  }

  /**
   * Moves the oldest of the days that are not moved yet into their files, one at a time, and stops at the first that
   * cannot be written: it and the rest stay in the summary for the next run.
   *
   * @param movedDates - the days moved so far; gains each one the store confirmed.
   */
  private async moveOlderDays(
    location: string,
    held: ISummaryDays,
    movedDates: Set<string>,
    scope: IRunHistoryWriteScope,
  ): Promise<IDiagnostic[]> {
    const dates = [...held.checksByDate.keys()].filter((date) => !movedDates.has(date)).sort();
    for (const date of dates.slice(0, summaryDaysMovedPerRun)) {
      const update = await this.dayWrites.updateDay(
        {
          location,
          date,
          known: null,
          change: (day) => this.addSummaryDay(day, date, held) ?? emptyCheckDay,
        },
        scope,
      );
      if (!update.isWritten) {
        return update.warnings;
      }
      movedDates.add(date);
    }
    return [];
  }

  /** The summary without the days moved. */
  private dropDays(
    summary: IRunHistorySummary | null,
    movedDates: ReadonlySet<string>,
  ): IRunHistorySummary | null {
    return summary === null
      ? null
      : {
          ...summary,
          checks: summary.checks.map((check) => ({
            ...check,
            days: check.days.filter(({ date }) => !movedDates.has(date)),
          })),
        };
  }
}
