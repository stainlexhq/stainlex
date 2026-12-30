import {
  historyDeliveryKept,
  historyLatencyBucketBoundsMs,
  historyRecentKept,
} from '../constants/run-history.constant.js';
import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import type { IRunHistoryCheck } from '../interfaces/i-run-history-check.js';
import type { IRunHistoryCheckFacts } from '../interfaces/i-run-history-check-facts.js';
import type { IRunHistoryCheckSummary } from '../interfaces/i-run-history-check-summary.js';
import type { IRunHistoryDay } from '../interfaces/i-run-history-day.js';
import type { IRunHistoryDelivery } from '../interfaces/i-run-history-delivery.js';
import type { IRunHistoryRecord } from '../interfaces/i-run-history-record.js';
import type { IRunHistorySummary } from '../interfaces/i-run-history-summary.js';

import { CheckDayService } from './check-day.service.js';
import { toOpenClaim } from './open-claim.function.js';
import { readDaysUpdatedAt } from './summary-days-mark.function.js';

/** One UTC day in milliseconds. */
const dayMs = 86_400_000;

/**
 * Folds run records into a location's rolling summary and reads latency percentiles from it (F48 M17, appendix
 * §A.4, design §4.4): the run path folds one record per run, the dashboard reads p50 and p95.
 *
 * @remarks
 * Pure: no clock, no store. The summary's `updatedAt` is the folded record's `finishedAt`, and the days it still holds
 * are cut by the record's own UTC day, so the same records always fold to the same bytes. The days are in daily files
 * (F50, appendix 2 §G); a summary counts them only where the store has no place for those.
 */
export class RunHistorySummaryService {
  private readonly dayFigures = new CheckDayService();

  /**
   * Folds a run record into its location's summary.
   *
   * @remarks
   * Each of the record's checks gains a result in `recent` (the newest `historyRecentKept` kept, oldest first). With
   * `keepDays` it is counted in its UTC day too, and days older than `keepDays` before the record's day are dropped;
   * without, the days stay as they are, and the summary says since when. A failed check becomes the
   * `lastFailure`, and the run's deliveries that name a check are kept with it (ruling R29). A check the run did
   * not select (the daemon runs only the due ones) or did not reach (`notRun`) keeps its entry unchanged, so its newest
   * result stays the last real one for the quorum, the streaks and the uptime. A check's `lastClaimSeq` is the quorum's,
   * from `lastClaimSeqs`, else carried over, and its `openClaim` follows from it.
   *
   * @param summary - the location's summary, or `null` when it has none.
   * @param record - the run's record.
   * @param keepDays - whole UTC days a check keeps in the summary, the record's day included; `null` when the run is
   *   counted in its daily file.
   * @param lastClaimSeqs - each check's newest quorum claim seen (design 2 §7.5); a check absent here, or every check
   *   when it is absent, keeps its `lastClaimSeq` and `openClaim`.
   * @returns a new summary for the record's location, checks sorted by name.
   */
  foldRecordIntoSummary(
    summary: IRunHistorySummary | null,
    record: IRunHistoryRecord,
    keepDays: number | null,
    lastClaimSeqs: ReadonlyMap<string, number> = new Map(),
  ): IRunHistorySummary {
    const checksByName = new Map((summary?.checks ?? []).map((check) => [check.name, check]));
    const answered = record.checks.filter(({ status }) => status !== MonitorCheckStatus.notRun);
    for (const check of answered) {
      const folded = this.foldCheck(checksByName.get(check.name), check, record, keepDays);
      const seq = lastClaimSeqs.get(check.name) ?? checksByName.get(check.name)?.lastClaimSeq;
      checksByName.set(
        check.name,
        seq === undefined ? folded : { ...folded, openClaim: toOpenClaim(seq), lastClaimSeq: seq },
      );
    }
    const checks = [...checksByName.values()].sort((left, right) =>
      left.name < right.name ? -1 : 1,
    );
    return {
      schemaVersion: 1,
      location: record.location,
      updatedAt: record.finishedAt,
      ...this.markOldDays(summary, checks, keepDays),
      checks,
    };
  }

  /** Since when the days the checks still hold are as they are; nothing when they hold none, or this run changed them. */
  private markOldDays(
    summary: IRunHistorySummary | null,
    checks: readonly IRunHistoryCheckSummary[],
    keepDays: number | null,
  ): Pick<IRunHistorySummary, 'daysUpdatedAt'> {
    const isHoldingOldDays = keepDays === null && checks.some(({ days }) => days.length > 0);
    return summary !== null && isHoldingOldDays
      ? { daysUpdatedAt: readDaysUpdatedAt(summary) }
      : {};
  }

  /**
   * Reads a latency percentile from a day's buckets (appendix §A.4): the bound of the bucket the percentile reaches,
   * so it is approximate.
   *
   * @param latencyBuckets - the 16 counts of a day, or several days' counts summed.
   * @param fraction - the percentile as a fraction: `0.5` for p50, `0.95` for p95.
   * @returns the bound in milliseconds; `Infinity` when the percentile falls in the bucket over the last bound;
   *   `null` when no result is counted.
   */
  readLatencyPercentile(latencyBuckets: readonly number[], fraction: number): number | null {
    const total = latencyBuckets.reduce((sum, count) => sum + count, 0);
    if (total === 0) {
      return null;
    }
    const target = Math.ceil(fraction * total);
    let reached = 0;
    const index = latencyBuckets.findIndex((count) => {
      reached += count;
      return reached >= target;
    });
    return historyLatencyBucketBoundsMs[index] ?? Number.POSITIVE_INFINITY;
  }

  /** One check's summary with this run's result folded in. */
  private foldCheck(
    previous: IRunHistoryCheckSummary | undefined,
    check: IRunHistoryCheck,
    record: IRunHistoryRecord,
    keepDays: number | null,
  ): IRunHistoryCheckSummary {
    const base = previous ?? { recent: [], days: [], lastFailure: null, openClaim: null };
    const result = {
      startedAt: record.startedAt,
      status: check.status,
      durationMs: check.durationMs,
    };
    const lastFailure =
      check.failure === null
        ? base.lastFailure
        : { startedAt: record.startedAt, runId: record.runId, summary: check.failure.summary };
    const deliveries = this.foldDeliveries(previous?.deliveries ?? [], check.name, record);
    return {
      name: check.name,
      recent: [...base.recent, result].slice(-historyRecentKept),
      days:
        keepDays === null
          ? base.days
          : this.foldDay(base.days, check, record.startedAt.slice(0, 10), keepDays),
      lastFailure,
      openClaim: base.openClaim,
      ...(deliveries.length > 0 ? { deliveries } : {}),
      ...this.pickFacts(check),
    };
  }

  /** The newest run's file, description, schedule and alert names, each only when the run recorded it (ruling R35). */
  private pickFacts({
    file,
    description,
    schedule,
    alerts,
  }: IRunHistoryCheck): IRunHistoryCheckFacts {
    return {
      ...(file === undefined ? {} : { file }),
      ...(description === undefined ? {} : { description }),
      ...(schedule === undefined ? {} : { schedule }),
      ...(alerts === undefined ? {} : { alerts }),
    };
  }

  /**
   * The check's kept deliveries with this run's that name it put first: the newest `historyDeliveryKept`, newest
   * first (ruling R29).
   */
  private foldDeliveries(
    kept: readonly IRunHistoryDelivery[],
    checkName: string,
    record: IRunHistoryRecord,
  ): IRunHistoryDelivery[] {
    const added = record.deliveries
      .filter((delivery) => delivery.checks.includes(checkName))
      .map(({ checks: _checks, ...delivery }) => ({
        ...delivery,
        startedAt: record.startedAt,
        runId: record.runId,
      }));
    return [...added, ...kept].slice(0, historyDeliveryKept);
  }

  /** The check's days with this result counted in its UTC day, those before the kept window dropped, oldest first. */
  private foldDay(
    days: readonly IRunHistoryDay[],
    check: IRunHistoryCheck,
    date: string,
    keepDays: number,
  ): IRunHistoryDay[] {
    const oldestKept = new Date(Date.parse(date) - (keepDays - 1) * dayMs)
      .toISOString()
      .slice(0, 10);
    const figures = this.dayFigures.addFigures(
      this.dayFigures.mapToFigures(days.find((candidate) => candidate.date === date)),
      this.dayFigures.readFigures(check),
    );
    return [
      ...days.filter((candidate) => candidate.date !== date && candidate.date >= oldestKept),
      this.dayFigures.mapToHistoryDay(date, figures),
    ].sort((left, right) => (left.date < right.date ? -1 : 1));
  }
}
