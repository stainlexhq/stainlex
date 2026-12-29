import type { IStatusFeedCheck } from './i-status-feed-check.js';
import type { IStatusFeedOutage } from './i-status-feed-outage.js';

/**
 * The status feed, `history/feed/<location>.json` (F50, appendix 2 §G): which checks of one location fail and since
 * when, in one small file a status page reads each minute.
 *
 * @remarks
 * Private: it holds check names and host names, never a path, a query, a port or a value that came from a secret
 * (ruling X-5), and it must never be in a public store.
 */
export interface IStatusFeed {
  /** The format's version; `1` is the only one. */
  schemaVersion: 1;
  /** Where the runs ran. */
  location: string;
  /** The id of the run that wrote it. */
  runId: string;
  /** When it was written, ISO 8601 UTC from `IClock`. */
  writtenAt: string;
  /**
   * The latest time by which the next run of any check is due, ISO 8601 UTC (`ScheduleService.latestNextRun`): a reader
   * calls the feed quiet only after that. Absent when no check has a schedule, and in a feed from before this field; a
   * reader then goes by the intervals.
   */
  nextRunBy?: string;
  /** `false` while the run's checks still go: a check that has not finished stands as the run before left it. */
  isRunFinished: boolean;
  /** How many locations must fail a check before it counts as failing: `quorum.minFailingLocations`, else 1. */
  minFailingLocations: number;
  /** The names of the hosts the checks called, sorted, each once, at most `statusFeedHostsKept`. */
  hosts: string[];
  /** Each loaded check that has run or was due, by name, in name order. */
  checks: Record<string, IStatusFeedCheck>;
  /** The outages of those checks, oldest first, the newest `outagesKept` of them. */
  outages: IStatusFeedOutage[];
}
