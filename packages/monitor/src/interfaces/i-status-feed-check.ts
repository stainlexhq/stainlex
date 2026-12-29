import type { StatusFeedState } from '../enums/status-feed-state.enum.js';

/**
 * One check in the status feed (F50, appendix 2 §G).
 */
export interface IStatusFeedCheck {
  /** How its newest run ended. */
  state: StatusFeedState;
  /**
   * The start of the first run of the unbroken row that ended in this state, ISO 8601 UTC. A check that fails or is
   * slow again after a skipped or cut-off run keeps the start of its outage.
   */
  since: string;
  /** How many runs in a row ended in this state, the newest included. */
  runsInState: number;
  /** When it last ran, ISO 8601 UTC; `null` when the deadline has come first in every run so far. */
  lastRunAt: string | null;
  /** The larger of the check's and the runner's interval, in milliseconds; `null` when neither is known. */
  intervalMs: number | null;
  /**
   * The latest time by which its run after `lastRunAt` is due, ISO 8601 UTC; absent as `nextRunBy` of the feed is, and
   * when it never ran.
   */
  nextRunBy?: string;
  /**
   * One letter for each of the newest ten runs, newest last (`statusFeedLetters`). A reader leaves out `k` and `n` when
   * it counts, as they say nothing about the service.
   */
  recent: string;
}
