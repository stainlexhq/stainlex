import { checkDayCountedRunsKept, emptyCheckDay } from '../constants/check-day.constant.js';
import { historyLatencyBucketBoundsMs } from '../constants/run-history.constant.js';
import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import type { ICheckDay } from '../interfaces/i-check-day.js';
import type { ICheckDayFigures } from '../interfaces/i-check-day-figures.js';
import type { ICountedRun } from '../interfaces/i-counted-run.js';
import type { IRunHistoryCheck } from '../interfaces/i-run-history-check.js';
import type { IRunHistoryDay } from '../interfaces/i-run-history-day.js';

/** A figure set with nothing counted. */
const noFigures: ICheckDayFigures = {
  passed: 0,
  failed: 0,
  skipped: 0,
  missed: 0,
  latencyBuckets: Array.from({ length: historyLatencyBucketBoundsMs.length + 1 }, () => 0),
};

/**
 * Counts runs in a location's day (F50, appendix 2 §G): the one rule of what a result counts as, for the daily files and
 * for the days a summary still holds.
 *
 * @remarks
 * Pure: no clock, no store. A run is counted once however often it writes: the day names the run and its write, and a
 * later write takes away what that one counted before it adds its own.
 */
export class CheckDayService {
  /**
   * Counts a run in a day, in place of what the day holds of the same run.
   *
   * @param day - the day as it is stored, or `null` when there is none.
   * @param runId - the run's id.
   * @param checksByWrite - the checks each of the run's writes counted, the first write first; the last is counted.
   * @returns the new day, checks sorted by name.
   */
  countRun(
    day: ICheckDay | null,
    runId: string,
    checksByWrite: ReadonlyArray<readonly IRunHistoryCheck[]>,
  ): ICheckDay {
    const { countedRuns, checks, ...header } = day ?? emptyCheckDay;
    const countedWrite = countedRuns.find((run) => run.runId === runId)?.write ?? 0;
    const figures = new Map(Object.entries(checks));
    this.countChecks(figures, checksByWrite[countedWrite - 1] ?? [], -1);
    this.countChecks(figures, checksByWrite.at(-1) ?? [], 1);
    const counted: ICountedRun = { runId, write: checksByWrite.length };
    return {
      ...header,
      countedRuns: [...countedRuns.filter((run) => run.runId !== runId), counted].slice(
        -checkDayCountedRunsKept,
      ),
      checks: this.sortByName(figures),
    };
  }

  /**
   * What one result of a check counts as.
   *
   * @param check - the check of a run record; one that did not run counts nothing.
   * @returns its figures: one run at most, its missed runs, and its latency unless it was skipped.
   */
  readFigures({ status, durationMs, missedRuns }: IRunHistoryCheck): ICheckDayFigures {
    if (status === MonitorCheckStatus.notRun) {
      return noFigures;
    }
    const boundIndex = historyLatencyBucketBoundsMs.findIndex((bound) => durationMs <= bound);
    const bucketIndex = boundIndex === -1 ? historyLatencyBucketBoundsMs.length : boundIndex;
    const isTimed = status !== MonitorCheckStatus.skipped;
    return {
      passed: status === MonitorCheckStatus.passed ? 1 : 0,
      failed: status === MonitorCheckStatus.failed ? 1 : 0,
      skipped: status === MonitorCheckStatus.skipped ? 1 : 0,
      missed: missedRuns,
      latencyBuckets: noFigures.latencyBuckets.map((_, index) =>
        isTimed && index === bucketIndex ? 1 : 0,
      ),
    };
  }

  /**
   * Adds two figure sets of one check.
   *
   * @param left - the first.
   * @param right - the second.
   * @param sign - `-1` takes the second away instead.
   * @returns a new set.
   */
  addFigures(left: ICheckDayFigures, right: ICheckDayFigures, sign: 1 | -1 = 1): ICheckDayFigures {
    return {
      passed: left.passed + sign * right.passed,
      failed: left.failed + sign * right.failed,
      skipped: left.skipped + sign * right.skipped,
      missed: left.missed + sign * right.missed,
      latencyBuckets: left.latencyBuckets.map(
        (count, index) => count + sign * (right.latencyBuckets[index] ?? 0),
      ),
    };
  }

  /**
   * Adds the figures of two sets of checks.
   *
   * @param left - each check's figures by its name.
   * @param right - the same, of the figures to add.
   * @returns a new set, sorted by name.
   */
  mergeChecks(left: ICheckDay['checks'], right: ICheckDay['checks']): ICheckDay['checks'] {
    const figures = new Map(Object.entries(left));
    for (const [name, added] of Object.entries(right)) {
      figures.set(name, this.addFigures(figures.get(name) ?? noFigures, added));
    }
    return this.sortByName(figures);
  }

  /**
   * Reads a summary's day as figures. A result the day counts in `runs` but in no latency bucket was skipped.
   *
   * @param day - the check's day in a summary, or `undefined` for none.
   * @returns the same day as figures.
   */
  mapToFigures(day: IRunHistoryDay | undefined): ICheckDayFigures {
    if (day === undefined) {
      return noFigures;
    }
    const timed = day.latencyBuckets.reduce((total, count) => total + count, 0);
    return {
      passed: timed - day.failures,
      failed: day.failures,
      skipped: day.runs - timed,
      missed: day.missedRuns,
      latencyBuckets: [...day.latencyBuckets],
    };
  }

  /**
   * Reads figures as a summary's day, which the dashboard draws.
   *
   * @param date - the UTC day, `yyyy-mm-dd`.
   * @param figures - the check's figures of that day.
   * @returns the same figures as a summary's day.
   */
  mapToHistoryDay(date: string, figures: ICheckDayFigures): IRunHistoryDay {
    return {
      date,
      runs: figures.passed + figures.failed + figures.skipped,
      failures: figures.failed,
      missedRuns: figures.missed,
      latencyBuckets: [...figures.latencyBuckets],
    };
  }

  /** Adds or takes away the figures of a run's checks; a check with no answer gets no entry of its own. */
  private countChecks(
    figures: Map<string, ICheckDayFigures>,
    checks: readonly IRunHistoryCheck[],
    sign: 1 | -1,
  ): void {
    for (const check of checks.filter(({ status }) => status !== MonitorCheckStatus.notRun)) {
      const before = figures.get(check.name) ?? noFigures;
      figures.set(check.name, this.addFigures(before, this.readFigures(check), sign));
    }
  }

  private sortByName(figures: ReadonlyMap<string, ICheckDayFigures>): ICheckDay['checks'] {
    return Object.fromEntries([...figures].sort(([left], [right]) => (left < right ? -1 : 1)));
  }
}
