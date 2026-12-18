import {
  parseRunFailureDetailText,
  parseRunHistorySummaryText,
  toRunHistoryText,
  type IMonitorStateWriteOutcome,
  type IRunFailureDetail,
  type IRunHistoryCheckSummary,
  type IRunHistoryRecord,
  type IRunHistoryStore,
  type IRunHistorySummary,
  type IRunHistorySummaryRead,
} from '@stainlex/monitor';

import { d1HistoryStatements } from '../constants/d1-statements.constant.js';
import type { ID1Database } from '../interfaces/i-d1-database.js';
import type { ID1DocumentRow } from '../interfaces/i-d1-document-row.js';
import type { ID1RunResult } from '../interfaces/i-d1-run-result.js';
import type { ID1SummaryCheckRow } from '../interfaces/i-d1-summary-check-row.js';
import type { ID1SummaryHeaderRow } from '../interfaces/i-d1-summary-header-row.js';

/** The error's message: D1's errors name the constraint or the cause, never a bound value. */
function describeError(error: unknown): string {
  return error instanceof Error ? error.message : 'D1 could not be used';
}

/**
 * Keeps the run history in D1 (F48 M17, task 1212, appendix §C.2), for the Cloudflare Workers runner.
 *
 * @remarks
 * A record and a failure detail are one create-only row each (`INSERT OR IGNORE`, zero changes meaning it exists). A
 * summary is a header row, whose `version` is the revision, and one row per check, since a whole summary can pass
 * D1's 2,000,000-byte row limit (facts G4). A write claims the header first, `UPDATE ... WHERE version = <read>`, so
 * a stale writer changes nothing and answers `isConflict`; then the check rows go in one `batch`. A crash between the two
 * leaves the new header over the old checks, which the next run's fold overwrites. Nothing rejects into the run.
 */
export class D1RunHistoryStore implements IRunHistoryStore {
  /** @param database - the Worker's D1 binding. */
  constructor(private readonly database: ID1Database) {}

  /** {@inheritDoc IRunHistoryStore.writeRecord} */
  writeRecord(record: IRunHistoryRecord): Promise<IMonitorStateWriteOutcome> {
    return this.createRow(d1HistoryStatements.insertRun, [
      record.runId,
      record.location,
      record.startedAt,
      toRunHistoryText(record),
    ]);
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
      const [headers, checks] = await Promise.all([
        this.database
          .prepare(d1HistoryStatements.readSummaryHeader)
          .bind(location)
          .all<ID1SummaryHeaderRow>(),
        this.database
          .prepare(d1HistoryStatements.readSummaryChecks)
          .bind(location)
          .all<ID1SummaryCheckRow>(),
      ]);
      const [header] = headers.results;
      return header === undefined
        ? { summary: null, problem: null, revision: null, isAccessFailure: false }
        : this.assembleSummary(header, checks.results);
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
      const [headers, checks] = await Promise.all([
        this.database.prepare(d1HistoryStatements.listSummaryHeaders).all<ID1SummaryHeaderRow>(),
        this.database.prepare(d1HistoryStatements.listSummaryChecks).all<ID1SummaryCheckRow>(),
      ]);
      return headers.results.map((header) =>
        this.assembleSummary(
          header,
          checks.results.filter((check) => check.location === header.location),
        ),
      );
    } catch {
      return [];
    }
  }

  /** {@inheritDoc IRunHistoryStore.writeSummary} */
  async writeSummary(
    summary: IRunHistorySummary,
    revision: string | null,
  ): Promise<IMonitorStateWriteOutcome> {
    const header = toRunHistoryText({ ...summary, checks: [] });
    try {
      const claim =
        revision === null
          ? this.database
              .prepare(d1HistoryStatements.insertSummaryHeader)
              .bind(summary.location, header)
          : this.database
              .prepare(d1HistoryStatements.updateSummaryHeader)
              .bind(summary.location, header, Number(revision));
      if ((await claim.run()).meta.changes === 0) {
        return {
          isWritten: false,
          problem: 'the summary changed since it was read',
          isConflict: true,
        };
      }
      if (summary.checks.length > 0) {
        await this.database.batch(
          summary.checks.map((check) =>
            this.database
              .prepare(d1HistoryStatements.writeSummaryCheck)
              .bind(summary.location, check.name, JSON.stringify(check)),
          ),
        );
      }
      return { isWritten: true, problem: null, isConflict: false };
    } catch (error) {
      return { isWritten: false, problem: describeError(error), isConflict: false };
    }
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
  async prune(location: string, before: string, failureDetailKept: number): Promise<void> {
    await this.database.prepare(d1HistoryStatements.deleteRunsBefore).bind(location, before).run();
    await this.database
      .prepare(d1HistoryStatements.deleteFailuresBeyond)
      .bind(location, failureDetailKept)
      .run();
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

  /**
   * Joins a header and its check rows into the summary the file store would read, validated as that store's text is.
   * An unparseable row is the same problem as an invalid summary: the next write replaces it.
   */
  private assembleSummary(
    header: ID1SummaryHeaderRow,
    rows: ID1SummaryCheckRow[],
  ): IRunHistorySummaryRead {
    const revision = String(header.version);
    try {
      const headerRead = parseRunHistorySummaryText(header.document, header.location);
      if (headerRead.summary === null) {
        return { ...headerRead, revision };
      }
      const checks = rows.map((row) => JSON.parse(row.document) as IRunHistoryCheckSummary);
      const whole = toRunHistoryText({ ...headerRead.summary, checks });
      return { ...parseRunHistorySummaryText(whole, header.location), revision };
    } catch {
      return {
        summary: null,
        problem: 'it is not valid JSON',
        revision,
        isAccessFailure: false,
      };
    }
  }
}
