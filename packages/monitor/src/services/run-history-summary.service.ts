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

import { toOpenClaim } from './open-claim.function.js';
/** One UTC day in milliseconds. */
const dayMs = 86_400_000;

/**
 * Folds run records into a location's rolling summary and reads latency percentiles from it (F48 M17, appendix
 * §A.4, design §4.4): the run path folds one record per run, the dashboard reads p50 and p95.
 *
 * @remarks
 * Pure: no clock, no store. The summary's `updatedAt` is the folded record's `finishedAt`, and its days are cut by
 * the record's own UTC day, so the same records always fold to the same bytes.
 */
export class RunHistorySummaryService {
  /**
   * Folds a run record into its location's summary.
   *
   * @remarks
   * Each of the record's checks gains a result in `recent` (the newest `historyRecentKept` kept, oldest first) and is
   * counted in its UTC day; days older than `keepDays` before the record's day are dropped. A failed check becomes the
   * `lastFailure`, and the run's deliveries that name a check are kept with it (ruling R29). A check the run did
   * not select (the daemon runs only the due ones) or did not reach (`notRun`) keeps its entry unchanged, so its newest
   * result stays the last real one for the quorum, the streaks and the uptime. A check's `lastClaimSeq` is the quorum's,
   * from `lastClaimSeqs`, else carried over, and its `openClaim` follows from it.
   *
   * @param summary - the location's summary, or `null` when it has none.
   * @param record - the run's record.
   * @param keepDays - whole UTC days a check keeps, the record's day included.
   * @param lastClaimSeqs - each check's newest quorum claim seen (design 2 §7.5); a check absent here, or every check
   *   when it is absent, keeps its `lastClaimSeq` and `openClaim`.
   * @returns a new summary for the record's location, checks sorted by name.
   */
  foldRecordIntoSummary(
    summary: IRunHistorySummary | null,
    record: IRunHistoryRecord,
    keepDays: number,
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
    return {
      schemaVersion: 1,
      location: record.location,
      updatedAt: record.finishedAt,
      checks: [...checksByName.values()].sort((left, right) => (left.name < right.name ? -1 : 1)),
    };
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
    keepDays: number,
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
      days: this.foldDay(base.days, check, record.startedAt.slice(0, 10), keepDays),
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
    const day = days.find((candidate) => candidate.date === date) ?? {
      date,
      runs: 0,
      failures: 0,
      missedRuns: 0,
      latencyBuckets: Array.from({ length: historyLatencyBucketBoundsMs.length + 1 }, () => 0),
    };
    const isFailed = check.status === MonitorCheckStatus.failed;
    const folded: IRunHistoryDay = {
      date,
      runs: day.runs + 1,
      failures: day.failures + (isFailed ? 1 : 0),
      missedRuns: day.missedRuns + check.missedRuns,
      latencyBuckets: this.countLatency(day.latencyBuckets, check),
    };
    return [
      ...days.filter((candidate) => candidate.date !== date && candidate.date >= oldestKept),
      folded,
    ].sort((left, right) => (left.date < right.date ? -1 : 1));
  }

  /** The buckets with the check's duration counted; a skipped check ran nothing and is not counted. */
  private countLatency(latencyBuckets: readonly number[], check: IRunHistoryCheck): number[] {
    if (check.status === MonitorCheckStatus.skipped) {
      return [...latencyBuckets];
    }
    const boundIndex = historyLatencyBucketBoundsMs.findIndex((bound) => check.durationMs <= bound);
    const index = boundIndex === -1 ? historyLatencyBucketBoundsMs.length : boundIndex;
    return latencyBuckets.map((count, bucket) => (bucket === index ? count + 1 : count));
  }
}
