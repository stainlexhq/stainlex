import {
  ClaimCreateOutcome,
  parseAlertClaimText,
  parseRunFailureDetailText,
  parseRunHistorySummaryText,
  toRunHistoryText,
  type IAlertClaim,
  type IAlertClaimStore,
  type ICheckDay,
  type ICheckDayRead,
  type IMonitorStateWriteOutcome,
  type IRunFailureDetail,
  type IRunHistoryRecord,
  type IRunHistoryStore,
  type IRunHistorySummary,
  type IRunHistorySummaryRead,
  type IStatusFeedRead,
} from '@stainlex/monitor';

import { d1HistoryStatements } from '../constants/d1-statements.constant.js';
import type { ID1Database } from '../interfaces/i-d1-database.js';
import type { ID1DocumentRow } from '../interfaces/i-d1-document-row.js';
import type { ID1RunResult } from '../interfaces/i-d1-run-result.js';
import type { ID1SummaryChunkRow } from '../interfaces/i-d1-summary-chunk-row.js';
import type { ID1SummaryHeaderRow } from '../interfaces/i-d1-summary-header-row.js';
import { D1CheckDayTableService } from './d1-check-day-table.service.js';
import { splitSummaryText } from './d1-summary-chunk.function.js';

/** Why a history in D1 has no status feed, and what to do about it (F50, part 3 §20). */
const noStatusFeedProblem =
  'history in D1 has no status feed, so a status page cannot follow this monitor; keep the history in an R2 store for one';

/** The error's message: D1's errors name the constraint or the cause, never a bound value. */
function describeError(error: unknown): string {
  return error instanceof Error ? error.message : 'D1 could not be used';
}

/**
 * Keeps the run history in D1 (F48 M17, task 1212, appendix §C.2 and its amendment of 2026-12-18), for the Cloudflare
 * Workers runner.
 *
 * @remarks
 * A record and a failure detail are one create-only row each (`INSERT OR IGNORE`, zero changes meaning it exists). A
 * summary is compact JSON in version-stamped chunk rows of at most `d1SummaryChunkMaxBytes`, and a header row naming
 * the committed version and its chunk count. A write (a) reads the header, refusing at once when its version is not the one read, and clears the chunks a failed write left
 * above the version read, (b) inserts the new version's chunks, (c) commits with `UPDATE ... WHERE version = <read>`, whose zero changes
 * answer `isConflict`, and (d) deletes the older versions' chunks, ignoring a failure. A reader reads the header and only
 * that version's chunks, so a write that failed before (c) is invisible and the old summary stays whole. `batch` is not
 * relied on to be a transaction (UNCONFIRMED). Nothing rejects into the run.
 *
 * A quorum claim (design 2 §7.5, appendix §C.2) is one create-only row of `_stainlex_monitor_claim`, keyed by
 * `(checkName, seq)`: `INSERT OR IGNORE`'s zero changes mean another location claimed that `seq` first.
 *
 * The daily files (F50, appendix 2 §G) are rows of `_stainlex_monitor_day`, see `D1CheckDayTableService`.
 *
 * It keeps no status feed (F50, part 3 §20): a status page reads the feed from an object store, with a key that may only
 * read.
 */
export class D1RunHistoryStore implements IRunHistoryStore, IAlertClaimStore {
  private readonly dayTable: D1CheckDayTableService;

  /** @param database - the Worker's D1 binding. */
  constructor(private readonly database: ID1Database) {
    this.dayTable = new D1CheckDayTableService(database);
  }

  /** {@inheritDoc IRunHistoryStore.writeRecord} */
  writeRecord(record: IRunHistoryRecord): Promise<IMonitorStateWriteOutcome> {
    return this.createRow(d1HistoryStatements.insertRun, [
      record.runId,
      record.location,
      record.startedAt,
      toRunHistoryText(record),
    ]);
  }

  /** {@inheritDoc IRunHistoryStore.replaceRecord} */
  async replaceRecord(record: IRunHistoryRecord): Promise<IMonitorStateWriteOutcome> {
    try {
      const updated = await this.database
        .prepare(d1HistoryStatements.updateRun)
        .bind(record.runId, toRunHistoryText(record))
        .run();
      return updated.meta.changes === 0
        ? await this.writeRecord(record)
        : { isWritten: true, problem: null, isConflict: false };
    } catch (error) {
      return { isWritten: false, problem: describeError(error), isConflict: false };
    }
  }

  /** {@inheritDoc IRunHistoryStore.writeFailureDetail} */
  writeFailureDetail(detail: IRunFailureDetail): Promise<IMonitorStateWriteOutcome> {
    return this.createRow(d1HistoryStatements.insertFailure, [
      detail.runId,
      detail.location,
      detail.check.name,
      detail.startedAt,
      toRunHistoryText(detail),
    ]);
  }

  /** {@inheritDoc IRunHistoryStore.readSummary} */
  async readSummary(location: string): Promise<IRunHistorySummaryRead> {
    try {
      const headers = await this.database
        .prepare(d1HistoryStatements.readSummaryHeader)
        .bind(location)
        .all<ID1SummaryHeaderRow>();
      const [header] = headers.results;
      if (header === undefined) {
        return { summary: null, problem: null, revision: null, isAccessFailure: false };
      }
      const chunks = await this.database
        .prepare(d1HistoryStatements.readSummaryChunks)
        .bind(location, header.version)
        .all<ID1SummaryChunkRow>();
      return this.assembleSummary(header, chunks.results);
    } catch (error) {
      return {
        summary: null,
        problem: describeError(error),
        revision: null,
        isAccessFailure: true,
      };
    }
  }

  /** {@inheritDoc IRunHistoryStore.listSummaries} */
  async listSummaries(): Promise<IRunHistorySummaryRead[]> {
    try {
      const [headers, chunks] = await Promise.all([
        this.database.prepare(d1HistoryStatements.listSummaryHeaders).all<ID1SummaryHeaderRow>(),
        this.database.prepare(d1HistoryStatements.listSummaryChunks).all<ID1SummaryChunkRow>(),
      ]);
      return await Promise.all(
        headers.results.map(async (header) => {
          const own = chunks.results.filter((chunk) => chunk.location === header.location);
          // Another location committed between the two reads, which a long run does every 15 s: its summary is read again,
          // as a summary that cannot be read makes the quorum alert alone.
          return own.length === header.chunkCount
            ? this.assembleSummary(header, own)
            : this.readSummary(header.location);
        }),
      );
    } catch (error) {
      const problem = `the summaries cannot be listed: ${describeError(error)}`;
      return [{ summary: null, problem, revision: null, isAccessFailure: true }];
    }
  }

  /** {@inheritDoc IRunHistoryStore.writeSummary} */
  async writeSummary(
    summary: IRunHistorySummary,
    revision: string | null,
  ): Promise<IMonitorStateWriteOutcome> {
    const read = revision === null ? 0 : Number(revision);
    const chunks = splitSummaryText(JSON.stringify(summary));
    try {
      const headers = await this.database
        .prepare(d1HistoryStatements.readSummaryHeader)
        .bind(summary.location)
        .all<ID1SummaryHeaderRow>();
      if ((headers.results[0]?.version ?? 0) !== read) {
        return this.toSummaryConflict();
      }
      await this.database
        .prepare(d1HistoryStatements.deleteSummaryChunksAbove)
        .bind(summary.location, read)
        .run();
      await this.database.batch(
        chunks.map((chunk, index) =>
          this.database
            .prepare(d1HistoryStatements.insertSummaryChunk)
            .bind(summary.location, read + 1, index, chunk),
        ),
      );
      const commit =
        revision === null
          ? this.database
              .prepare(d1HistoryStatements.insertSummaryHeader)
              .bind(summary.location, chunks.length)
          : this.database
              .prepare(d1HistoryStatements.updateSummaryHeader)
              .bind(summary.location, chunks.length, read);
      if ((await commit.run()).meta.changes === 0) {
        return this.toSummaryConflict();
      }
    } catch (error) {
      return { isWritten: false, problem: describeError(error), isConflict: false };
    }
    await this.deleteOlderChunks(summary.location, read + 1);
    return { isWritten: true, problem: null, isConflict: false, revision: String(read + 1) };
  }

  /** {@inheritDoc IRunHistoryStore.readDay} */
  readDay(location: string, date: string): Promise<ICheckDayRead> {
    return this.dayTable.readDay(location, date);
  }

  /** {@inheritDoc IRunHistoryStore.readDays} */
  readDays(location: string, firstDate: string, lastDate: string): Promise<ICheckDayRead[]> {
    return this.dayTable.readDays(location, firstDate, lastDate);
  }

  /** {@inheritDoc IRunHistoryStore.writeDay} */
  writeDay(
    location: string,
    date: string,
    day: ICheckDay,
    revision: string | null,
  ): Promise<IMonitorStateWriteOutcome> {
    return this.dayTable.writeDay(location, date, day, revision);
  }

  /** Answers `isUnsupported` with no query: D1 keeps no status feed. */
  readFeed(_location: string): Promise<IStatusFeedRead> {
    return Promise.resolve({
      feed: null,
      problem: noStatusFeedProblem,
      isAccessFailure: false,
      isUnsupported: true,
    });
  }

  /** Writes nothing: D1 keeps no status feed. */
  writeFeed(): Promise<IMonitorStateWriteOutcome> {
    return Promise.resolve({ isWritten: false, problem: noStatusFeedProblem, isConflict: false });
  }

  /** {@inheritDoc IRunHistoryStore.readFailureDetails} */
  async readFailureDetails(
    location: string,
    check: string,
    kept: number,
  ): Promise<IRunFailureDetail[]> {
    try {
      const rows = await this.database
        .prepare(d1HistoryStatements.readFailureDetails)
        .bind(location, check, kept)
        .all<ID1DocumentRow>();
      return rows.results
        .map((row) => parseRunFailureDetailText(row.document))
        .filter((detail): detail is IRunFailureDetail => detail !== null);
    } catch {
      return [];
    }
  }

  /** {@inheritDoc IRunHistoryStore.prune} */
  async prune(
    location: string,
    before: string,
    failureDetailKept: number,
    daysBefore: string,
  ): Promise<void> {
    await this.database.prepare(d1HistoryStatements.deleteRunsBefore).bind(location, before).run();
    await this.database
      .prepare(d1HistoryStatements.deleteFailuresBeyond)
      .bind(location, failureDetailKept)
      .run();
    await this.database.prepare(d1HistoryStatements.deleteSummaryChunksStale).bind(location).run();
    await this.dayTable.deleteDaysBefore(location, daysBefore);
  }

  /** {@inheritDoc IAlertClaimStore.latestClaim} */
  async latestClaim(check: string): Promise<IAlertClaim | null> {
    const rows = await this.database
      .prepare(d1HistoryStatements.readClaims)
      .bind(check, 1)
      .all<ID1DocumentRow>();
    const [row] = rows.results;
    if (row === undefined) {
      return null;
    }
    const claim = parseAlertClaimText(row.document, check);
    if (claim === null) {
      throw new Error(`the newest claim of ${check} is not a readable claim`);
    }
    return claim;
  }

  /** {@inheritDoc IAlertClaimStore.readClaims} */
  async readClaims(check: string, kept: number): Promise<IAlertClaim[]> {
    try {
      const rows = await this.database
        .prepare(d1HistoryStatements.readClaims)
        .bind(check, kept)
        .all<ID1DocumentRow>();
      return rows.results
        .map((row) => parseAlertClaimText(row.document, check))
        .filter((claim): claim is IAlertClaim => claim !== null);
    } catch {
      return [];
    }
  }

  /** {@inheritDoc IAlertClaimStore.createClaim} */
  async createClaim(claim: IAlertClaim): Promise<ClaimCreateOutcome> {
    const outcome = await this.createRow(d1HistoryStatements.insertClaim, [
      claim.check,
      claim.seq,
      toRunHistoryText(claim),
    ]);
    if (outcome.isWritten) {
      return ClaimCreateOutcome.created;
    }
    return outcome.isConflict ? ClaimCreateOutcome.exists : ClaimCreateOutcome.unavailable;
  }

  /** Inserts one row create-only: zero changes means a row of that key exists. */
  private async createRow(
    sql: string,
    values: Array<string | number>,
  ): Promise<IMonitorStateWriteOutcome> {
    let result: ID1RunResult;
    try {
      result = await this.database
        .prepare(sql)
        .bind(...values)
        .run();
    } catch (error) {
      return { isWritten: false, problem: describeError(error), isConflict: false };
    }
    const isConflict = result.meta.changes === 0;
    return {
      isWritten: !isConflict,
      problem: isConflict ? 'the row already exists' : null,
      isConflict,
    };
  }

  /** The outcome of a summary that changed since the run read it, which is left as it is. */
  private toSummaryConflict(): IMonitorStateWriteOutcome {
    return { isWritten: false, problem: 'the summary changed since it was read', isConflict: true };
  }

  /** Deletes the chunks of versions before a committed one; a failure leaves them for the next write or prune. */
  private async deleteOlderChunks(location: string, committed: number): Promise<void> {
    try {
      await this.database
        .prepare(d1HistoryStatements.deleteSummaryChunksBefore)
        .bind(location, committed)
        .run();
    } catch {
      // The committed version is already in place, and the next write or prune sweeps these.
    }
  }

  /**
   * Joins the committed version's chunks into the summary the file store would read, validated as that store's text is.
   * Fewer chunks than the header counts is not content that is wrong but a read that raced a commit: an access
   * failure, so the stored summary is not written over.
   */
  private assembleSummary(
    header: ID1SummaryHeaderRow,
    chunks: ID1SummaryChunkRow[],
  ): IRunHistorySummaryRead {
    const revision = String(header.version);
    if (chunks.length !== header.chunkCount) {
      const problem = 'the summary is incomplete, its chunks are missing';
      return { summary: null, problem, revision, isAccessFailure: true };
    }
    const text = chunks.map((chunk) => chunk.document).join('');
    return { ...parseRunHistorySummaryText(text, header.location), revision };
  }
}
