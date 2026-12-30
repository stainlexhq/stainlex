import type { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import type { IOutageRecord } from './i-outage-record.js';
import type { IToldCheckState } from './i-told-check-state.js';

/**
 * What the state file keeps of one check between runs (F48, appendix C.1): enough to report a recovery and
 * missed runs (design §8.2) and to decide `--due` (design §8.1).
 */
export interface IMonitorCheckState {
  /** The check's name. */
  name: string;
  /** When it last ran, as an ISO 8601 UTC string from `IClock`. */
  lastRunAt: string;
  /** How that run ended. */
  lastStatus: MonitorCheckStatus;
  /** Runs failed in a row up to and including the last one; `0` when it passed. */
  consecutiveFailures: number;
  /** When the current run of failures began, ISO 8601 UTC; `null` while passing. */
  failingSince: string | null;
  /**
   * The check's schedule interval in milliseconds: `every`'s value, or the gap between the first two cron fire
   * times after `lastRunAt` (design §8.2). `null` for a check with no schedule, which never misses a run.
   */
  scheduleIntervalMs: number | null;
  /**
   * The PagerDuty channels holding a delivered, unresolved trigger for this check, sorted (M17 design §5.6, appendix
   * §A.6, G-25). Absent when there is none, so a state with no PagerDuty channel is written as before M17.
   */
  openIncidents?: string[];
  /**
   * The `seq` of the newest quorum claim of the check this location has seen (M17 appendix §C.3, design 2 §7.5): odd
   * when it is an `open` claim. Absent until a quorum claims or reads one, so a state with no quorum is written as
   * before M17.
   */
  lastClaimSeq?: number;
  /**
   * The check's outages, oldest first, the one under way last with no end (F50, appendix 2 §G): among the newest
   * `outagesKept` of every check together. Absent when there is none, so a state with no outage is written as before
   * M22.
   */
  outages?: IOutageRecord[];
  /**
   * What the alert channels were last told, when a run stored a change of the check and died before its alerts (F50,
   * appendix 2 §G). The next run that reaches the check compares its result with this and not with the fields above, and
   * the check is due at once. Absent whenever every change was told.
   */
  lastTold?: IToldCheckState;
}
