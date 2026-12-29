import { Cron } from 'croner';

import { ScheduleInvalidException } from '../exceptions/schedule-invalid.exception.js';
import type { ILoadedCheck } from '../interfaces/i-loaded-check.js';
import type { ILoadedSchedule } from '../interfaces/i-loaded-schedule.js';
import type { IMonitorState } from '../interfaces/i-monitor-state.js';
import type { IScheduleInterval } from '../interfaces/i-schedule-interval.js';

/** Slack that `isDue` allows, so a 5-minute CI cron that runs at 4 min 50 s does not skip a 5-minute check. */
const dueSlackMs = 30_000;

/** A cron expression has five fields: minute, hour, day of month, month, day of week. */
const cronFieldCount = 5;

/** Numbers, ranges, lists and steps only: no `L`, `W`, `#`, `?`, names or seconds (design §8.1). */
const cronFieldPattern = /^[\d*,/-]+$/;

/** A fixed date to ask "does this ever fire": the clock is never read, and 2000 is a leap year. */
const neverFiresProbe = new Date('2000-01-01T00:00:00.000Z');

/**
 * Computes when a check fires next, its interval and whether it is due (design §8.1). All times are UTC.
 *
 * @remarks
 * The only place that imports croner (stack decisions S19). Time is never read here: `after` and `now` are
 * parameters.
 */
export class ScheduleService {
  /**
   * Checks a cron expression against design §8.1.
   *
   * @param expression - the five-field cron as written in the check file.
   * @returns `null` when it is valid and fires at some time, else a sentence saying what is wrong.
   */
  validateCron(expression: string): string | null {
    const fields = expression.trim().split(/\s+/);
    if (fields.length !== cronFieldCount) {
      return `The cron expression "${expression}" must have five fields: minute, hour, day of month, month, day of week.`;
    }
    if (!fields.every((field) => cronFieldPattern.test(field))) {
      return `The cron expression "${expression}" may use only numbers, ranges, lists and steps.`;
    }
    try {
      return this.parse(expression).nextRun(neverFiresProbe) === null
        ? `The cron expression "${expression}" never fires.`
        : null;
    } catch (error) {
      if (error instanceof Error) {
        return `The cron expression "${expression}" is not valid: ${error.message}`;
      }
      throw error;
    }
  }

  /**
   * The first fire time strictly after a moment.
   *
   * @param schedule - the check's schedule.
   * @param after - the moment to look after.
   * @returns for `every`, `after` plus the interval; for cron, the next matching minute in UTC.
   * @throws ScheduleInvalidException when the schedule has neither `every` nor a cron that fires.
   */
  nextFireAfter(schedule: ILoadedSchedule, after: Date): Date {
    if (schedule.everyMs !== null) {
      return new Date(after.getTime() + schedule.everyMs);
    }
    if (schedule.cron === null) {
      throw new ScheduleInvalidException('The schedule has neither "every" nor "cron".');
    }
    const next = this.parse(schedule.cron).nextRun(after);
    if (next === null) {
      throw new ScheduleInvalidException(`The cron expression "${schedule.cron}" never fires.`);
    }
    return next;
  }

  /**
   * The gap between fires, for missed-run detection (design §8.2).
   *
   * @param schedule - the check's schedule.
   * @param after - for cron, the moment whose next two fires are measured (the check's `lastRunAt`).
   * @returns `every`'s value, or for cron the gap between the first two fire times after `after`.
   */
  intervalMs(schedule: ILoadedSchedule, after: Date): number {
    if (schedule.everyMs !== null) {
      return schedule.everyMs;
    }
    const first = this.nextFireAfter(schedule, after);
    return this.nextFireAfter(schedule, first).getTime() - first.getTime();
  }

  /**
   * Whether `--due` keeps a check.
   *
   * @param schedule - the check's schedule.
   * @param lastRunAt - when the check last ran, or `null` when it has no state entry.
   * @param now - the current time.
   * @returns `true` with no state entry, or when the next fire after `lastRunAt` is at or before `now` plus
   *   30 s of slack.
   */
  isDue(schedule: ILoadedSchedule, lastRunAt: Date | null, now: Date): boolean {
    if (lastRunAt === null) {
      return true;
    }
    return this.nextFireAfter(schedule, lastRunAt).getTime() <= now.getTime() + dueSlackMs;
  }

  /**
   * Design §8.1: under `--due`, keeps a check whose schedule is due against its `lastRunAt` (a check with no state
   * entry, or with a change that was never told, is due);
   * a check with no schedule is kept only when named.
   *
   * @param checks - the checks left after `names…`.
   * @param state - the state the previous run left.
   * @param names - the names given on the command line.
   * @param now - the run's time.
   * @returns the checks to run, in the order given.
   */
  selectDue(
    checks: readonly ILoadedCheck[],
    state: IMonitorState,
    names: readonly string[],
    now: Date,
  ): ILoadedCheck[] {
    const lastRunByName = this.indexToldRuns(state);
    return checks.filter((check) => {
      if (check.schedule === null) {
        return names.includes(check.file.name);
      }
      return this.isDue(check.schedule, lastRunByName.get(check.file.name) ?? null, now);
    });
  }

  /**
   * When each check last ran, but for a check with a change that was stored and never told (F50, appendix 2 §G): that
   * one counts as not run, so it is due at once and its alert does not wait a whole interval.
   *
   * @param state - the state the previous run left.
   * @returns the last run by check name.
   */
  indexToldRuns(state: IMonitorState): Map<string, Date> {
    return new Map(
      state.checks
        .filter(({ lastTold }) => lastTold === undefined)
        .map(({ name, lastRunAt }) => [name, new Date(lastRunAt)]),
    );
  }

  /**
   * The order a run starts its checks in: the check that has waited longest since its last run first, so a deadline
   * that cuts one run after another short never cuts off the same checks each time (F50, appendix 2 §G).
   *
   * @param checks - the run's selected checks.
   * @param state - the state the previous run left; a check the deadline cut off kept its `lastRunAt` there.
   * @returns the checks that never ran, then the others by their last run, oldest first; equal ones by name.
   */
  orderByOldestRun(checks: readonly ILoadedCheck[], state: IMonitorState): ILoadedCheck[] {
    const lastRunByName = new Map(state.checks.map((entry) => [entry.name, entry.lastRunAt]));
    // An ISO 8601 UTC instant sorts as text, and the empty text of a check that never ran sorts first.
    const sortKeyOf = ({ file }: ILoadedCheck): string =>
      `${lastRunByName.get(file.name) ?? ''} ${file.name}`;
    return checks.toSorted((left, right) => (sortKeyOf(left) < sortKeyOf(right) ? -1 : 1));
  }

  /**
   * Each scheduled check's interval, measured from its `lastRunAt`, else from now (design §8.2).
   *
   * @param checks - the run's selected checks.
   * @param previous - the state the previous run left.
   * @param now - the run's time.
   * @returns one interval per check that has a schedule.
   */
  resolveIntervals(
    checks: readonly ILoadedCheck[],
    previous: IMonitorState,
    now: Date,
  ): IScheduleInterval[] {
    const lastRunByName = new Map(previous.checks.map((entry) => [entry.name, entry.lastRunAt]));
    return checks.flatMap((check) => {
      if (check.schedule === null) {
        return [];
      }
      const lastRunAt = lastRunByName.get(check.file.name);
      const after = lastRunAt === undefined ? now : new Date(lastRunAt);
      return [
        {
          checkName: check.file.name,
          intervalMs: this.intervalMs(check.schedule, after),
        },
      ];
    });
  }

  private parse(expression: string): Cron {
    return new Cron(expression, { timezone: 'UTC', paused: true });
  }
}
