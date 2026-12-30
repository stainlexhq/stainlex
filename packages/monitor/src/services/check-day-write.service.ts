import type { IDiagnostic } from '@stainlex/diagnostics';

import {
  checkDayWriteAttempts,
  checkDayWriteWaitLimitMs,
} from '../constants/check-day.constant.js';
import { sameObjectWriteGapMs } from '../constants/partial-run-write.constant.js';
import {
  historyUnreadableCode,
  historyUnwritableCode,
  utcDayLength,
} from '../constants/run-history.constant.js';
import type { ICheckDay } from '../interfaces/i-check-day.js';
import type { ICheckDayRead } from '../interfaces/i-check-day-read.js';
import type { ICheckDayTarget } from '../interfaces/i-check-day-target.js';
import type { ICheckDayUpdate } from '../interfaces/i-check-day-update.js';
import type { IMonitorStateWriteOutcome } from '../interfaces/i-monitor-state-write-outcome.js';
import type { IRunHistoryRecord } from '../interfaces/i-run-history-record.js';
import type { IRunHistoryWriteScope } from '../interfaces/i-run-history-write-scope.js';
import { CheckDayService } from './check-day.service.js';
import { RunHistoryWarningService } from './run-history-warning.service.js';

/** An update that changed nothing in the store and raised nothing. */
const unchanged: ICheckDayUpdate = {
  isWritten: false,
  stored: null,
  unsupportedProblem: null,
  warnings: [],
};

/**
 * Changes daily files (F50, appendix 2 §G), and counts a run in the file of the UTC day it started, exactly once.
 *
 * @remarks
 * One read a run and one write each time the run writes. A write goes over the revision read, so when another run has
 * changed the day in between, this one reads it again and makes its change to that; when the store takes no more writes
 * of the day for now, it waits first. The day names the runs it holds, so
 * a write that landed although its answer was lost is found there and not counted twice.
 */
export class CheckDayWriteService {
  private readonly days = new CheckDayService();

  private readonly warnings = new RunHistoryWarningService();

  /**
   * Counts the run as far as its checks have got, in place of what its writes before counted.
   *
   * @param record - the run's record as it is now.
   * @param scope - the history store, and what the run has counted so far, which is brought up to date.
   * @param prepare - what is to be done to the stored day in the same write, before the run is counted.
   * @returns what it came to.
   */
  async countRun(
    record: IRunHistoryRecord,
    scope: IRunHistoryWriteScope,
    prepare: (day: ICheckDay | null) => ICheckDay | null = (day) => day,
  ): Promise<ICheckDayUpdate> {
    const progress = scope.progress.day;
    progress.checksByWrite.push(record.checks);
    const known = progress.stored;
    progress.stored = null;
    const update = await this.updateDay(
      {
        location: record.location,
        date: record.startedAt.slice(0, utcDayLength),
        known,
        change: (day) => this.days.countRun(prepare(day), record.runId, progress.checksByWrite),
      },
      scope,
    );
    progress.stored = update.stored;
    return update;
  }

  /**
   * Changes one daily file, on the day as it is stored when the write lands. A change that gives the stored day back is
   * there already, and nothing is written.
   *
   * @param target - the day and the change.
   * @param scope - the history store.
   * @returns what it came to; nothing written and no Warning when the store has no place for daily files, or when a
   *   write of a run whose checks still go was given up.
   */
  async updateDay(target: ICheckDayTarget, scope: IRunHistoryWriteScope): Promise<ICheckDayUpdate> {
    const { location, date, known, change } = target;
    const startedAtMs = scope.clock.now().getTime();
    for (let attempt = 1; ; attempt += 1) {
      const read = (attempt === 1 ? known : null) ?? (await scope.store.readDay(location, date));
      const refusal = this.findRefusal(read, scope);
      if (refusal !== null) {
        return refusal;
      }
      const day = change(read.day);
      const outcome = await this.writeChangedDay(location, day, read, scope);
      if (outcome.isWritten) {
        return this.mapToWritten(read, day, outcome.revision ?? null, scope);
      }
      if (!(await this.canTryAgain(outcome, attempt, startedAtMs, scope))) {
        return { ...unchanged, warnings: [this.warnUnwritten(date, outcome.problem, scope)] };
      }
    }
  }

  /**
   * Whether a refused write can work when it is made again: at once after another run's write, and after a wait when the
   * store takes no more writes of the day for now.
   *
   * @returns `false` after any other failure or {@link checkDayWriteAttempts}, and once
   *   {@link checkDayWriteWaitLimitMs} have passed or the write was given up while it waited.
   */
  private async canTryAgain(
    { isConflict, isThrottled }: IMonitorStateWriteOutcome,
    attempt: number,
    startedAtMs: number,
    { clock, timer, partialSignal }: IRunHistoryWriteScope,
  ): Promise<boolean> {
    if (attempt >= checkDayWriteAttempts) {
      return false;
    }
    if (isConflict) {
      return true;
    }
    if (isThrottled !== true || clock.now().getTime() - startedAtMs >= checkDayWriteWaitLimitMs) {
      return false;
    }
    await timer.wait(sameObjectWriteGapMs, partialSignal ?? new AbortController().signal);
    return partialSignal?.aborted !== true;
  }

  /** Writes the day over the one read, unless the change left it as it was. */
  private async writeChangedDay(
    location: string,
    day: ICheckDay,
    read: ICheckDayRead,
    { store }: IRunHistoryWriteScope,
  ): Promise<IMonitorStateWriteOutcome> {
    return day === read.day
      ? { isWritten: true, problem: null, isConflict: false }
      : store.writeDay(location, read.date, day, read.revision);
  }

  /** What an update comes to when the day must not be written; `null` when it may. */
  private findRefusal(read: ICheckDayRead, scope: IRunHistoryWriteScope): ICheckDayUpdate | null {
    if (scope.partialSignal?.aborted === true) {
      return unchanged;
    }
    if (read.isUnsupported === true) {
      return { ...unchanged, unsupportedProblem: read.problem };
    }
    return read.isAccessFailure
      ? { ...unchanged, warnings: [this.warnUnread(read, 'was not updated', scope)] }
      : null;
  }

  /** What a written day comes to; it is known from now on only when the store named its new revision. */
  private mapToWritten(
    read: ICheckDayRead,
    day: ICheckDay,
    revision: string | null,
    scope: IRunHistoryWriteScope,
  ): ICheckDayUpdate {
    return {
      isWritten: true,
      stored:
        revision === null
          ? null
          : { date: read.date, day, problem: null, revision, isAccessFailure: false },
      unsupportedProblem: null,
      warnings: read.problem === null ? [] : [this.warnUnread(read, 'starts afresh', scope)],
    };
  }

  private warnUnwritten(
    date: string,
    problem: string | null,
    scope: IRunHistoryWriteScope,
  ): IDiagnostic {
    const cause = problem ?? 'the store gave no reason';
    const message = `The daily file of ${date} cannot be written, so it was not updated: ${cause}.`;
    return this.warnings.build(historyUnwritableCode, message, scope);
  }

  private warnUnread(
    { date, problem }: ICheckDayRead,
    consequence: string,
    scope: IRunHistoryWriteScope,
  ): IDiagnostic {
    const cause = problem ?? 'the store gave no reason';
    const message = `The daily file of ${date} cannot be read, so it ${consequence}: ${cause}.`;
    return this.warnings.build(historyUnreadableCode, message, scope);
  }
}
