import {
  dashboardFailureDetailKept,
  dashboardUptimeWindowDays,
} from '../constants/dashboard.constant.js';
import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import type { IDashboardCheck } from '../interfaces/i-dashboard-check.js';
import type { IDashboardCheckLocation } from '../interfaces/i-dashboard-check-location.js';
import type { IDashboardLastFailure } from '../interfaces/i-dashboard-last-failure.js';
import type { IDashboardModel } from '../interfaces/i-dashboard-model.js';
import type { IDashboardSummarySource } from '../interfaces/i-dashboard-summary-source.js';
import type { IDashboardUnavailableHistory } from '../interfaces/i-dashboard-unavailable-history.js';
import type { IDashboardUptime } from '../interfaces/i-dashboard-uptime.js';
import type { IRunFailureDetail } from '../interfaces/i-run-failure-detail.js';
import type { IRunHistoryCheckSummary } from '../interfaces/i-run-history-check-summary.js';
import type { IRunHistoryDay } from '../interfaces/i-run-history-day.js';
import type { IRunHistoryResult } from '../interfaces/i-run-history-result.js';
import type { IRunHistoryStore } from '../ports/run-history-store.port.js';
import { RunHistorySummaryService } from './run-history-summary.service.js';

/** One UTC day in milliseconds. */
const dayMs = 86_400_000;

/** Orders failures newest first, then by run id so equal start times keep one order. */
function compareNewestFirst(
  left: IRunFailureDetail | IDashboardLastFailure,
  right: IRunFailureDetail | IDashboardLastFailure,
): number {
  if (left.startedAt !== right.startedAt) {
    return left.startedAt > right.startedAt ? -1 : 1;
  }
  return left.runId > right.runId ? -1 : 1;
}

/**
 * Reads the run history the dashboard shows and merges it per check and location (F48 M17, design §4.7, appendix
 * §A.4): each location's summary, and each failed check's newest failure details.
 *
 * @remarks
 * No clock: every window ends with the UTC day of the newest summary's `updatedAt`, so the same history always gives
 * the same model. Uptime counts by whole UTC day, the summary's own granularity: a skipped run counts against it (it
 * fails the run), a missed run, which did not run, is not counted. A skipped result is the one a day counts in `runs`
 * but in neither `failures` nor `latencyBuckets`, so passed runs are the buckets' total less the failures.
 */
export class DashboardModelService {
  constructor(private readonly summaries = new RunHistorySummaryService()) {}

  /**
   * Reads every history and builds the dashboard's model.
   *
   * @param histories - every `--history` value, in the order given.
   * @param createStore - the store of one history value.
   * @returns the model; a summary that cannot be read is in `unavailable`, never a rejection.
   */
  async readModel(
    histories: readonly string[],
    createStore: (history: string) => IRunHistoryStore,
  ): Promise<IDashboardModel> {
    const unavailable: IDashboardUnavailableHistory[] = [];
    const sources: IDashboardSummarySource[] = [];
    const reads = await Promise.all(
      histories.map(async (history) => {
        const store = createStore(history);
        return { history, store, summaryReads: await store.listSummaries() };
      }),
    );
    for (const { history, store, summaryReads } of reads) {
      for (const { summary, problem } of summaryReads) {
        if (summary !== null) {
          sources.push({ history, store, summary });
        } else if (problem !== null) {
          unavailable.push({ history, problem });
        }
      }
    }
    const newestSources = this.keepNewestPerLocation(sources);
    const failures = await this.readFailures(newestSources);
    return { histories, unavailable, ...this.buildChecks(newestSources, failures) };
  }

  /**
   * One source per location, sorted by location: when two histories hold the same location, the summary updated last.
   */
  private keepNewestPerLocation(
    sources: readonly IDashboardSummarySource[],
  ): IDashboardSummarySource[] {
    const byLocation = new Map<string, IDashboardSummarySource>();
    for (const source of sources) {
      const kept = byLocation.get(source.summary.location);
      if (kept === undefined || source.summary.updatedAt > kept.summary.updatedAt) {
        byLocation.set(source.summary.location, source);
      }
    }
    return [...byLocation.values()].sort((left, right) =>
      left.summary.location < right.summary.location ? -1 : 1,
    );
  }

  /**
   * The newest failure details of every check with a recorded failure, over every location, newest first, by check.
   */
  private async readFailures(
    sources: readonly IDashboardSummarySource[],
  ): Promise<Map<string, IRunFailureDetail[]>> {
    const detailLists = await Promise.all(
      sources.flatMap(({ store, summary }) =>
        summary.checks
          .filter((check) => check.lastFailure !== null)
          .map((check) =>
            store.readFailureDetails(summary.location, check.name, dashboardFailureDetailKept),
          ),
      ),
    );
    const byCheck = new Map<string, IRunFailureDetail[]>();
    for (const detail of detailLists.flat()) {
      byCheck.set(detail.check.name, [...(byCheck.get(detail.check.name) ?? []), detail]);
    }
    for (const [name, details] of byCheck) {
      byCheck.set(name, details.sort(compareNewestFirst).slice(0, dashboardFailureDetailKept));
    }
    return byCheck;
  }

  /** The locations, the newest update and one merged entry per check, failing checks first, then by name. */
  private buildChecks(
    sources: readonly IDashboardSummarySource[],
    failures: ReadonlyMap<string, IRunFailureDetail[]>,
  ): Pick<IDashboardModel, 'locations' | 'updatedAt' | 'checks'> {
    const updatedAt = sources.reduce<string | null>(
      (newest, { summary }) =>
        newest === null || summary.updatedAt > newest ? summary.updatedAt : newest,
      null,
    );
    const referenceDay = updatedAt === null ? 0 : Date.parse(updatedAt.slice(0, 10));
    const names = [
      ...new Set(sources.flatMap(({ summary }) => summary.checks.map(({ name }) => name))),
    ];
    const checks = names.map((name) =>
      this.buildCheck(name, sources, referenceDay, failures.get(name) ?? []),
    );
    checks.sort((left, right) => {
      if (left.isFailing !== right.isFailing) {
        return left.isFailing ? -1 : 1;
      }
      return left.name < right.name ? -1 : 1;
    });
    return { locations: sources.map(({ summary }) => summary.location), updatedAt, checks };
  }

  /** One check merged over every location. */
  private buildCheck(
    name: string,
    sources: readonly IDashboardSummarySource[],
    referenceDay: number,
    failures: IRunFailureDetail[],
  ): IDashboardCheck {
    const summaries = sources.map(({ summary }) => ({
      location: summary.location,
      check: summary.checks.find((candidate) => candidate.name === name) ?? null,
    }));
    const locations = summaries.map(({ location, check }) =>
      this.buildLocation(location, check, referenceDay),
    );
    const present = summaries.flatMap(({ location, check }) =>
      check === null ? [] : [{ location, check }],
    );
    const lastFailures = present.flatMap(({ location, check }): IDashboardLastFailure[] =>
      check.lastFailure === null ? [] : [{ ...check.lastFailure, location }],
    );
    const allDays = present.map(({ check }) => check.days);
    return {
      name,
      isFailing: locations.some(({ status }) => status === MonitorCheckStatus.failed),
      locations,
      uptime: this.measureUptime(allDays, referenceDay),
      p95Ms: this.readNewestDayPercentile(allDays, referenceDay, 0.95),
      lastFailure: lastFailures.sort(compareNewestFirst)[0] ?? null,
      openClaim: present.find(({ check }) => check.openClaim !== null)?.check.openClaim ?? null,
      failures,
    };
  }

  /** One check at one location: its newest status and streak, uptime and newest day's percentiles. */
  private buildLocation(
    location: string,
    summary: IRunHistoryCheckSummary | null,
    referenceDay: number,
  ): IDashboardCheckLocation {
    const recent = summary?.recent ?? [];
    const streak = this.countStreak(recent);
    const days = summary === null ? [] : [summary.days];
    return {
      location,
      summary,
      status: recent.at(-1)?.status ?? null,
      streak,
      streakSince: recent[recent.length - streak]?.startedAt ?? null,
      uptime: this.measureUptime(days, referenceDay),
      p50Ms: this.readNewestDayPercentile(days, referenceDay, 0.5),
      p95Ms: this.readNewestDayPercentile(days, referenceDay, 0.95),
    };
  }

  /** How many of the newest results in a row ended as the newest did; `0` with none. */
  private countStreak(recent: readonly IRunHistoryResult[]): number {
    const newestStatus = recent.at(-1)?.status;
    let streak = 0;
    while (streak < recent.length && recent[recent.length - 1 - streak]?.status === newestStatus) {
      streak += 1;
    }
    return streak;
  }

  /** The uptime of every window over the days of one or more locations. */
  private measureUptime(
    dayLists: readonly IRunHistoryDay[][],
    referenceDay: number,
  ): IDashboardUptime {
    const measure = (windowDays: number): number | null => {
      const days = this.selectWindow(dayLists, referenceDay, windowDays);
      const runs = days.reduce((sum, day) => sum + day.runs, 0);
      const passed = days.reduce(
        (sum, day) =>
          sum + day.latencyBuckets.reduce((total, count) => total + count, 0) - day.failures,
        0,
      );
      return runs === 0 ? null : passed / runs;
    };
    return {
      lastDay: measure(dashboardUptimeWindowDays.lastDay),
      lastWeek: measure(dashboardUptimeWindowDays.lastWeek),
      lastMonth: measure(dashboardUptimeWindowDays.lastMonth),
    };
  }

  /** A latency percentile over the newest UTC day, the buckets of every location summed. */
  private readNewestDayPercentile(
    dayLists: readonly IRunHistoryDay[][],
    referenceDay: number,
    fraction: number,
  ): number | null {
    const buckets = this.selectWindow(dayLists, referenceDay, 1).reduce<number[]>(
      (sums, day) => day.latencyBuckets.map((count, index) => count + (sums[index] ?? 0)),
      [],
    );
    return this.summaries.readLatencyPercentile(buckets, fraction);
  }

  /** The days of every list inside the window of `windowDays` UTC days ending with the reference day. */
  private selectWindow(
    dayLists: readonly IRunHistoryDay[][],
    referenceDay: number,
    windowDays: number,
  ): IRunHistoryDay[] {
    const oldestKept = new Date(referenceDay - (windowDays - 1) * dayMs).toISOString().slice(0, 10);
    return dayLists.flat().filter((day) => day.date >= oldestKept);
  }
}
