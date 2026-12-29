import { outagesKept } from '../constants/outage-log.constant.js';
import {
  statusFeedLetters,
  statusFeedRecentKept,
  statusFeedSchemaVersion,
} from '../constants/status-feed.constant.js';
import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import { StatusFeedState } from '../enums/status-feed-state.enum.js';
import type { IMonitorCheckResult } from '../interfaces/i-monitor-check-result.js';
import type { IMonitorCheckState } from '../interfaces/i-monitor-check-state.js';
import type { IOutageRecord } from '../interfaces/i-outage-record.js';
import type { IStatusFeed } from '../interfaces/i-status-feed.js';
import type { IStatusFeedCheck } from '../interfaces/i-status-feed-check.js';
import type { IStatusFeedOutage } from '../interfaces/i-status-feed-outage.js';
import type { IStatusFeedSource } from '../interfaces/i-status-feed-source.js';
import { OutageLogService } from './outage-log.service.js';
import { ScheduleService } from './schedule.service.js';
import { collectStatusFeedHosts } from './status-feed-hosts.function.js';

/**
 * Builds the status feed (F50, appendix 2 §G): which checks fail and since when, for a status page to read.
 *
 * @remarks
 * Pure: the feed is a function of the feed as it was before the run and of what the run found, so a run that writes it
 * several times folds itself in once.
 */
export class StatusFeedService {
  private readonly outageLog = new OutageLogService();

  private readonly schedules = new ScheduleService();

  /**
   * Folds one run into the feed.
   *
   * @param previous - the feed as it was before the run; `null` when there was none, or none that could be read.
   * @param source - what the run found, the state it leaves and the checks the directory holds.
   * @returns the feed. A check the run did not finish keeps its entry, and one the directory no longer holds is left
   *   out, with its outages.
   */
  buildFeed(previous: IStatusFeed | null, source: IStatusFeedSource): IStatusFeed {
    const checks = this.foldChecks(previous, source);
    return {
      schemaVersion: statusFeedSchemaVersion,
      location: source.location,
      runId: source.runId,
      writtenAt: source.writtenAt.toISOString(),
      ...this.resolveNextRun(source),
      isRunFinished: source.isRunFinished,
      minFailingLocations: source.minFailingLocations ?? previous?.minFailingLocations ?? 1,
      hosts: collectStatusFeedHosts(source, previous?.hosts ?? []),
      checks: Object.fromEntries(checks),
      outages: this.listOutages(previous, source).filter(({ check }) => checks.has(check)),
    };
  }

  /** Every loaded check's entry by name, in name order: the run's own folded in, the others as they were. */
  private foldChecks(
    previous: IStatusFeed | null,
    source: IStatusFeedSource,
  ): Map<string, IStatusFeedCheck> {
    const previousByName = new Map(Object.entries(previous?.checks ?? {}));
    const resultByName = new Map(source.report.checks.map((result) => [result.name, result]));
    const entryByName = new Map(source.nextState.checks.map((entry) => [entry.name, entry]));
    const folded = source.loadedCheckNames
      .toSorted((left, right) => (left < right ? -1 : 1))
      .flatMap((name): Array<[string, IStatusFeedCheck]> => {
        const result = resultByName.get(name);
        const check =
          result === undefined
            ? previousByName.get(name)
            : this.foldRun(previousByName.get(name), result, entryByName.get(name), source);
        return check === undefined ? [] : [[name, this.applySchedule(name, check, source)]];
      });
    return new Map(folded);
  }

  /** One check's entry after its run. */
  private foldRun(
    previous: IStatusFeedCheck | undefined,
    result: IMonitorCheckResult,
    entry: IMonitorCheckState | undefined,
    { report, runnerIntervalMs }: IStatusFeedSource,
  ): IStatusFeedCheck {
    const state = this.toState(result);
    return {
      state,
      ...this.countInState(previous, state, entry, report.startedAt),
      lastRunAt: entry?.lastRunAt ?? null,
      intervalMs: this.resolveInterval(entry?.scheduleIntervalMs, runnerIntervalMs),
      recent: `${previous?.recent ?? ''}${statusFeedLetters[state]}`.slice(-statusFeedRecentKept),
    };
  }

  /** By when the next run of any check is due; nothing when none has a schedule. */
  private resolveNextRun({
    schedulesByCheck,
    writtenAt,
    runnerIntervalMs,
  }: IStatusFeedSource): Pick<IStatusFeed, 'nextRunBy'> {
    const latestRuns = [...schedulesByCheck.values()].map((schedule) =>
      this.schedules.latestNextRun(schedule, writtenAt, runnerIntervalMs).getTime(),
    );
    return latestRuns.length === 0
      ? {}
      : { nextRunBy: new Date(Math.min(...latestRuns)).toISOString() };
  }

  /** An entry with the time its next run is due by, also when this run left the check out: its schedule may be new. */
  private applySchedule(
    name: string,
    { nextRunBy: _replaced, ...check }: IStatusFeedCheck,
    { schedulesByCheck, runnerIntervalMs }: IStatusFeedSource,
  ): IStatusFeedCheck {
    const schedule = schedulesByCheck.get(name);
    if (schedule === undefined || check.lastRunAt === null) {
      return check;
    }
    const lastRunAt = new Date(check.lastRunAt);
    const nextRunBy = this.schedules.latestNextRun(schedule, lastRunAt, runnerIntervalMs);
    return { ...check, nextRunBy: nextRunBy.toISOString() };
  }

  /** The larger of the check's and the runner's interval; `null` when neither is known. */
  private resolveInterval(
    scheduleIntervalMs: number | null | undefined,
    runnerIntervalMs: number | null,
  ): number | null {
    const intervalMs = Math.max(scheduleIntervalMs ?? 0, runnerIntervalMs ?? 0);
    return intervalMs === 0 ? null : intervalMs;
  }

  /**
   * Since when the check is in its state, and for how many runs. Slow and failing are two states of one outage, so a
   * change between them starts anew; from any other state, or with no feed before, the outage the state holds knows the
   * start, also when skipped runs or a lost feed lie in between.
   */
  private countInState(
    previous: IStatusFeedCheck | undefined,
    state: StatusFeedState,
    entry: IMonitorCheckState | undefined,
    startedAt: string,
  ): Pick<IStatusFeedCheck, 'since' | 'runsInState'> {
    if (previous?.state === state) {
      return { since: previous.since, runsInState: previous.runsInState + 1 };
    }
    const isOutageCarriedOn = this.isInOutage(state) && !this.isInOutage(previous?.state);
    const outage = this.findOpenOutage(entry);
    return isOutageCarriedOn && outage !== undefined
      ? { since: outage.startedAt, runsInState: outage.failedRuns }
      : { since: startedAt, runsInState: 1 };
  }

  /** The check's outage that has not ended; `undefined` when it has none. */
  private findOpenOutage(entry: IMonitorCheckState | undefined): IOutageRecord | undefined {
    return entry?.outages?.find(({ endedAt }) => endedAt === null);
  }

  /** Whether a check in this state has an outage. */
  private isInOutage(state: StatusFeedState | undefined): boolean {
    return state === StatusFeedState.failing || state === StatusFeedState.slow;
  }

  /** The state a run leaves its check in. */
  private toState(result: IMonitorCheckResult): StatusFeedState {
    switch (result.status) {
      case MonitorCheckStatus.passed:
        return StatusFeedState.passing;
      case MonitorCheckStatus.failed:
        return this.outageLog.isSlowRun(result) ? StatusFeedState.slow : StatusFeedState.failing;
      case MonitorCheckStatus.skipped:
        return StatusFeedState.skipped;
      case MonitorCheckStatus.notRun:
        return StatusFeedState.notRun;
    }
  }

  /** The newest outages the state holds, oldest first; those the feed held when the state could not be read. */
  private listOutages(
    previous: IStatusFeed | null,
    { nextState, isStateUnreadable }: IStatusFeedSource,
  ): IStatusFeedOutage[] {
    if (isStateUnreadable && previous !== null) {
      return previous.outages;
    }
    return nextState.checks
      .flatMap(({ name, outages = [] }) => outages.map((outage) => ({ check: name, ...outage })))
      .sort((left, right) => (this.toSortKey(left) < this.toSortKey(right) ? -1 : 1))
      .slice(-outagesKept);
  }

  /** An ISO 8601 UTC instant sorts as text; outages of one instant sort by check. */
  private toSortKey({ startedAt, check }: IStatusFeedOutage): string {
    return `${startedAt} ${check}`;
  }
}
