import type { ICheckDay } from '../interfaces/i-check-day.js';
import type { ICheckDayRead } from '../interfaces/i-check-day-read.js';
import type { IMonitorStateWriteOutcome } from '../interfaces/i-monitor-state-write-outcome.js';
import type { IRunFailureDetail } from '../interfaces/i-run-failure-detail.js';
import type { IRunHistoryRecord } from '../interfaces/i-run-history-record.js';
import type { IRunHistorySummary } from '../interfaces/i-run-history-summary.js';
import type { IRunHistorySummaryRead } from '../interfaces/i-run-history-summary-read.js';
import type { IStatusFeed } from '../interfaces/i-status-feed.js';
import type { IStatusFeedRead } from '../interfaces/i-status-feed-read.js';

/**
 * Keeps the run history under one `--history` (F48 M17, appendix §A.1 and §C.1, design §4.4 to §4.6): one
 * record per run, which only that run replaces while it lasts, a failure detail per failed check, one rolling summary per
 * location, and one daily file per location and UTC day (F50, appendix 2 §G).
 *
 * @remarks
 * The CLI and the daemon bind `FileRunHistoryStore`; the serverless runners bind their object stores and D1. Every
 * key comes from `run-history-key.function.ts` and every stored text from `toRunHistoryText`, so all stores hold the
 * same bytes. A write answers its outcome rather than rejecting, so history never fails a run (design §4.5); the
 * outcome reuses the state's `IMonitorStateWriteOutcome`.
 */
export interface IRunHistoryStore {
  /**
   * Writes a run record, create-only: a run never writes over another's record.
   *
   * @param record - the run's record.
   * @returns written; else `isConflict` when a record of that run already exists, or the problem.
   */
  writeRecord(record: IRunHistoryRecord): Promise<IMonitorStateWriteOutcome>;

  /**
   * Writes a run's record over the one the same run wrote before (F50, appendix 2 §G), or creates it when that write
   * did not land. Only the run that owns the record's id calls it, so it needs no precondition.
   *
   * @param record - the run's record as it is now.
   * @returns written, or the problem.
   */
  replaceRecord(record: IRunHistoryRecord): Promise<IMonitorStateWriteOutcome>;

  /**
   * Writes a failed check's detail, create-only.
   *
   * @param detail - the check's full redacted result.
   * @returns written; else `isConflict` when that detail already exists, or the problem.
   */
  writeFailureDetail(detail: IRunFailureDetail): Promise<IMonitorStateWriteOutcome>;

  /**
   * Reads one location's summary.
   *
   * @param location - the location.
   * @returns the summary with its revision; `null` with no problem when it is missing; `null` with the problem when
   *   it cannot be read or parsed, `isAccessFailure` telling the two apart.
   */
  readSummary(location: string): Promise<IRunHistorySummaryRead>;

  /**
   * Reads every location's summary, for the dashboard and the quorum.
   *
   * @returns one read per stored summary, sorted by location; empty when there is none; one read with no summary and
   *   `isAccessFailure` when the summaries cannot be listed.
   */
  listSummaries(): Promise<IRunHistorySummaryRead[]>;

  /**
   * Replaces one location's summary, whole.
   *
   * @param summary - the summary to keep.
   * @param revision - the revision the run read, or `null`; a store with preconditions refuses to write over another.
   * @returns written; else `isConflict` when the summary changed since it was read, or the problem.
   */
  writeSummary(
    summary: IRunHistorySummary,
    revision: string | null,
  ): Promise<IMonitorStateWriteOutcome>;

  /**
   * Reads one location's daily file (F50, appendix 2 §G).
   *
   * @param location - the location.
   * @param date - the UTC day, `yyyy-mm-dd`.
   * @returns the day with its revision; `null` with no problem when it is missing; `null` with the problem otherwise. A
   *   store that has no place for daily files answers `isUnsupported`, with what its user can do as the problem.
   */
  readDay(location: string, date: string): Promise<ICheckDayRead>;

  /**
   * Reads one location's daily files from one UTC day to another, for the dashboard.
   *
   * @param location - the location.
   * @param firstDate - the oldest day, `yyyy-mm-dd`.
   * @param lastDate - the newest day, `yyyy-mm-dd`.
   * @returns one read per stored day, oldest first; empty when there is none; one read of `firstDate` with the problem
   *   when the days cannot be listed or the store has no place for them.
   */
  readDays(location: string, firstDate: string, lastDate: string): Promise<ICheckDayRead[]>;

  /**
   * Replaces one location's daily file, whole. Two runs may count on the same day at once, so every store refuses to
   * write over another's.
   *
   * @param location - the location.
   * @param date - the UTC day, `yyyy-mm-dd`.
   * @param day - the day to keep.
   * @param revision - the revision read, or `null` for a day that was missing.
   * @returns written, with the new revision; else `isConflict` when the day changed since it was read, or the problem.
   */
  writeDay(
    location: string,
    date: string,
    day: ICheckDay,
    revision: string | null,
  ): Promise<IMonitorStateWriteOutcome>;

  /**
   * Reads one location's status feed (F50, appendix 2 §G).
   *
   * @param location - the location.
   * @returns the feed; `null` with no problem when it is missing; `null` with the problem when it cannot be read or
   *   parsed, `isAccessFailure` telling the two apart. A store that keeps no feed answers `isUnsupported`, with what
   *   its user can do as the problem.
   */
  readFeed(location: string): Promise<IStatusFeedRead>;

  /**
   * Replaces one location's status feed, whole (F50, appendix 2 §G). A location's runs do not overlap, so it needs no
   * precondition.
   *
   * @param feed - the feed to keep.
   * @returns written, or the problem; never written by a store that keeps no feed.
   */
  writeFeed(feed: IStatusFeed): Promise<IMonitorStateWriteOutcome>;

  /**
   * Reads a check's newest failure details at one location.
   *
   * @param location - the location.
   * @param check - the check's name.
   * @param kept - how many of the newest to read.
   * @returns up to `kept` details, newest first; a detail that cannot be read or parsed is left out, and none when
   *   they cannot be listed.
   */
  readFailureDetails(location: string, check: string, kept: number): Promise<IRunFailureDetail[]>;

  /**
   * Deletes one location's old history (design §4.6): the run records of UTC days before `before`, and each check's
   * failure details beyond the newest `failureDetailKept`. An object or file store also deletes each check's quorum
   * claims beyond the newest `alertClaimsKept` (shared by every location, so any location's prune may do it); D1 keeps
   * its claim rows, whose primary key keeps the newest a one-row read. Daily files have a limit of their own. The summary
   * and the status feed are left alone.
   *
   * @param location - the location.
   * @param before - the oldest UTC day whose run records are kept, `yyyy-mm-dd`.
   * @param failureDetailKept - how many failure details to keep per check.
   * @param daysBefore - the oldest UTC day whose daily file is kept, `yyyy-mm-dd`.
   */
  prune(
    location: string,
    before: string,
    failureDetailKept: number,
    daysBefore: string,
  ): Promise<void>;
}
