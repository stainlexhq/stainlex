import { dashboardUptimeWindowDays } from '../constants/dashboard.constant.js';
import { defaultHistoryKeepDays, utcDayLength } from '../constants/run-history.constant.js';
import type { ICheckDay } from '../interfaces/i-check-day.js';
import type { ICheckDayRead } from '../interfaces/i-check-day-read.js';
import type { IDashboardSources } from '../interfaces/i-dashboard-sources.js';
import type { IDashboardSummarySource } from '../interfaces/i-dashboard-summary-source.js';
import type { IDashboardUnavailableHistory } from '../interfaces/i-dashboard-unavailable-history.js';
import type { IDashboardUptime } from '../interfaces/i-dashboard-uptime.js';
import type { IRunHistoryDay } from '../interfaces/i-run-history-day.js';
import type { IRunHistorySummary } from '../interfaces/i-run-history-summary.js';
import { CheckDayService } from './check-day.service.js';
import { RunHistorySummaryService } from './run-history-summary.service.js';
import { SummaryDaysConversionService } from './summary-days-conversion.service.js';

/** One UTC day in milliseconds. */
const dayMs = 86_400_000;

/** The UTC day `count` days before a day given in milliseconds, `yyyy-mm-dd`. */
const readDayBefore = (dayStartMs: number, count: number): string =>
  new Date(dayStartMs - count * dayMs).toISOString().slice(0, utcDayLength);

/**
 * Reads the days the dashboard shows from the daily files (F50, appendix 2 §G) and measures uptime and latency over
 * them (F48 M17, design §4.7).
 *
 * @remarks
 * A location shows the newest `keepDays` days, as it did when its summary held them. The days a summary still holds are
 * added to those of the files, each once, so a history shows the same before, during and after its days are moved.
 */
export class DashboardDaysService {
  private readonly days = new CheckDayService();

  private readonly conversion = new SummaryDaysConversionService();

  private readonly summaries = new RunHistorySummaryService();

  /**
   * Reads the days of every source.
   *
   * @param sources - one source per location.
   * @returns the sources with every check's days in its summary, and the daily files that could not be read.
   */
  async readDays(sources: readonly IDashboardSummarySource[]): Promise<IDashboardSources> {
    const unavailable: IDashboardUnavailableHistory[] = [];
    const reads = await Promise.all(sources.map((source) => this.readStoredDays(source)));
    const sourcesWithDays = sources.map((source, index) => {
      const dayReads = reads[index] ?? [];
      for (const { date, problem, isUnsupported } of dayReads) {
        if (problem !== null && isUnsupported !== true) {
          const { location } = source.summary;
          unavailable.push({
            history: source.history,
            problem: `the daily file of ${location} for ${date} is left out: ${problem}`,
          });
        }
      }
      return { ...source, summary: this.fillDays(source.summary, dayReads) };
    });
    return { sources: sourcesWithDays, unavailable };
  }

  /**
   * The uptime of every window over the days of one or more locations.
   *
   * @param dayLists - the check's days at each location.
   * @param referenceDay - the start of the newest day of the history, in milliseconds.
   * @returns the share of runs that passed in each window; `null` in one with no run.
   */
  measureUptime(dayLists: readonly IRunHistoryDay[][], referenceDay: number): IDashboardUptime {
    const measure = (windowDays: number): number | null => {
      const days = this.selectWindow(dayLists, referenceDay, windowDays);
      const runs = days.reduce((sum, day) => sum + day.runs, 0);
      const passed = days.reduce((sum, day) => sum + this.days.mapToFigures(day).passed, 0);
      return runs === 0 ? null : passed / runs;
    };
    return {
      lastDay: measure(dashboardUptimeWindowDays.lastDay),
      lastWeek: measure(dashboardUptimeWindowDays.lastWeek),
      lastMonth: measure(dashboardUptimeWindowDays.lastMonth),
    };
  }

  /**
   * A latency percentile over the newest UTC day, the buckets of every location summed.
   *
   * @param dayLists - the check's days at each location.
   * @param referenceDay - the start of the newest day of the history, in milliseconds.
   * @param fraction - the percentile as a fraction: `0.5` for p50, `0.95` for p95.
   * @returns as `RunHistorySummaryService.readLatencyPercentile`.
   */
  readNewestDayPercentile(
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

  /** The daily files of the days a location shows: the newest `keepDays` up to its newest run. */
  private readStoredDays({ store, summary }: IDashboardSummarySource): Promise<ICheckDayRead[]> {
    const lastDate = summary.updatedAt.slice(0, utcDayLength);
    const keepDays = summary.keepDays ?? defaultHistoryKeepDays;
    return store.readDays(
      summary.location,
      readDayBefore(Date.parse(lastDate), keepDays - 1),
      lastDate,
    );
  }

  /** The summary with each check's days from the daily files and those the summary still holds, oldest first. */
  private fillDays(
    summary: IRunHistorySummary,
    dayReads: readonly ICheckDayRead[],
  ): IRunHistorySummary {
    const held = this.conversion.readSummaryDays(summary);
    const stored = new Map(dayReads.map(({ date, day }) => [date, day]));
    const dates = [...new Set([...stored.keys(), ...held.checksByDate.keys()])].sort();
    const days = dates.map((date): [string, ICheckDay['checks']] => [
      date,
      this.conversion.addSummaryDay(stored.get(date) ?? null, date, held)?.checks ?? {},
    ]);
    return {
      ...summary,
      checks: summary.checks.map((check) => ({
        ...check,
        days: days.flatMap(([date, { [check.name]: figures }]) =>
          figures === undefined ? [] : [this.days.mapToHistoryDay(date, figures)],
        ),
      })),
    };
  }

  /** The days of every list inside the window of `windowDays` UTC days ending with the reference day. */
  private selectWindow(
    dayLists: readonly IRunHistoryDay[][],
    referenceDay: number,
    windowDays: number,
  ): IRunHistoryDay[] {
    const oldestKept = readDayBefore(referenceDay, windowDays - 1);
    return dayLists.flat().filter((day) => day.date >= oldestKept);
  }
}
