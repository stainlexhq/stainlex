import { d1HistoryStatements } from '../constants/d1-statements.constant.js';
import type { ID1AllResult } from '../interfaces/i-d1-all-result.js';
import type { ID1Database } from '../interfaces/i-d1-database.js';
import type { ID1FailureRow } from '../interfaces/i-d1-failure-row.js';
import type { ID1RunResult } from '../interfaces/i-d1-run-result.js';
import type { ID1RunRow } from '../interfaces/i-d1-run-row.js';
import type { ID1Statement } from '../interfaces/i-d1-statement.js';
import type { ID1SummaryCheckRow } from '../interfaces/i-d1-summary-check-row.js';
import type { ID1SummaryHeaderRow } from '../interfaces/i-d1-summary-header-row.js';

/** What a bound statement runs with: its values, as text. */
type D1Values = string[];

/** Orders rows by one text column, as D1's binary collation does for ASCII. */
function byColumn<R>(column: keyof R): (left: R, right: R) => number {
  return (left, right) => String(left[column]).localeCompare(String(right[column]), 'en');
}

/**
 * A D1 binding held in memory that answers exactly the statements of `d1HistoryStatements` and throws on any other, so
 * a drift between the store and the SQL constant fails a spec (F48 M17, task 1212).
 *
 * @remarks
 * It counts the rows each write changes, as D1 bills them, and a `batch` runs its statements in order.
 */
export class InMemoryD1HistoryDatabase implements ID1Database {
  /** Rows written so far, the free tier's counter. */
  rowsWritten = 0;
  /** Makes every call reject, as D1 does when it is unavailable. */
  isFailing = false;
  /** How many `batch` calls were made. */
  batchCalls = 0;

  /** `_stainlex_monitor_run` rows. */
  readonly runs: ID1RunRow[] = [];
  /** `_stainlex_monitor_failure` rows. */
  readonly failures: ID1FailureRow[] = [];
  /** `_stainlex_monitor_summary` rows. */
  readonly summaries: ID1SummaryHeaderRow[] = [];
  /** `_stainlex_monitor_summary_check` rows. */
  readonly summaryChecks: ID1SummaryCheckRow[] = [];

  /**
   * @param sql - one of `d1HistoryStatements`.
   * @returns the statement.
   * @throws Error when the SQL is not one of `d1HistoryStatements`.
   */
  prepare(sql: string): ID1Statement {
    if (!Object.values<string>(d1HistoryStatements).includes(sql)) {
      throw new Error(`InMemoryD1HistoryDatabase does not answer: ${sql}`);
    }
    return this.statement(sql, []);
  }

  /**
   * @param statements - statements prepared here, values bound.
   * @returns one result per statement.
   */
  async batch(statements: ID1Statement[]): Promise<ID1RunResult[]> {
    this.batchCalls += 1;
    const results: ID1RunResult[] = [];
    for (const statement of statements) {
      results.push(await statement.run());
    }
    return results;
  }

  private statement(sql: string, values: D1Values): ID1Statement {
    return {
      bind: (...bound) => this.statement(sql, bound.map(String)),
      first: () => Promise.reject(new Error('InMemoryD1HistoryDatabase has no first()')),
      all: <T>() => this.guard(() => this.select(sql, values) as ID1AllResult<T>),
      run: () => this.guard(() => this.execute(sql, values)),
    };
  }

  private guard<T>(action: () => T): Promise<T> {
    return this.isFailing
      ? Promise.reject(new Error('D1_ERROR: unavailable'))
      : Promise.resolve(action());
  }

  private select(
    sql: string,
    [location = '', checkName = '', kept = '0']: D1Values,
  ): ID1AllResult<object> {
    const rowsBySql = new Map<string, () => object[]>([
      [
        d1HistoryStatements.readSummaryHeader,
        (): object[] => this.summaries.filter((row) => row.location === location),
      ],
      [
        d1HistoryStatements.listSummaryHeaders,
        (): object[] => [...this.summaries].sort(byColumn('location')),
      ],
      [
        d1HistoryStatements.readSummaryChecks,
        (): object[] =>
          this.summaryChecks.filter((row) => row.location === location).sort(byColumn('checkName')),
      ],
      [
        d1HistoryStatements.listSummaryChecks,
        (): object[] =>
          [...this.summaryChecks].sort(byColumn('checkName')).sort(byColumn('location')),
      ],
      [
        d1HistoryStatements.readFailureDetails,
        (): object[] =>
          this.failures
            .filter((row) => row.location === location && row.checkName === checkName)
            .sort(byColumn('startedAt'))
            .reverse()
            .slice(0, Number(kept)),
      ],
    ]);
    const read = rowsBySql.get(sql);
    if (read === undefined) {
      throw new Error(`InMemoryD1HistoryDatabase cannot read rows with: ${sql}`);
    }
    return { results: read().map((row) => ({ ...row })) };
  }

  private execute(sql: string, values: D1Values): ID1RunResult {
    const [first = '', second = '', third = '', fourth = '', fifth = ''] = values;
    const writes = new Map<string, () => ID1RunResult>([
      [
        d1HistoryStatements.insertRun,
        (): ID1RunResult =>
          this.insertRun({ runId: first, location: second, startedAt: third, document: fourth }),
      ],
      [
        d1HistoryStatements.insertFailure,
        (): ID1RunResult =>
          this.insertFailure({
            runId: first,
            location: second,
            checkName: third,
            startedAt: fourth,
            document: fifth,
          }),
      ],
      [
        d1HistoryStatements.insertSummaryHeader,
        (): ID1RunResult => this.insertHeader({ location: first, version: 1, document: second }),
      ],
      [
        d1HistoryStatements.updateSummaryHeader,
        (): ID1RunResult => this.updateHeader(first, second, Number(third)),
      ],
      [
        d1HistoryStatements.writeSummaryCheck,
        (): ID1RunResult =>
          this.upsertCheck({ location: first, checkName: second, document: third }),
      ],
      [d1HistoryStatements.deleteRunsBefore, (): ID1RunResult => this.deleteRuns(first, second)],
      [
        d1HistoryStatements.deleteFailuresBeyond,
        (): ID1RunResult => this.deleteFailuresBeyond(first, Number(second)),
      ],
    ]);
    const write = writes.get(sql);
    if (write === undefined) {
      throw new Error(`InMemoryD1HistoryDatabase cannot run: ${sql}`);
    }
    return write();
  }

  private insertRun(row: ID1RunRow): ID1RunResult {
    if (this.runs.some((stored) => stored.runId === row.runId)) {
      return { meta: { changes: 0 } };
    }
    this.runs.push(row);
    return this.result(1);
  }

  private insertFailure(row: ID1FailureRow): ID1RunResult {
    const exists = this.failures.some(
      (stored) => stored.runId === row.runId && stored.checkName === row.checkName,
    );
    if (exists) {
      return { meta: { changes: 0 } };
    }
    this.failures.push(row);
    return this.result(1);
  }

  private insertHeader(row: ID1SummaryHeaderRow): ID1RunResult {
    if (this.summaries.some((stored) => stored.location === row.location)) {
      return { meta: { changes: 0 } };
    }
    this.summaries.push(row);
    return this.result(1);
  }

  private updateHeader(location: string, document: string, version: number): ID1RunResult {
    const header = this.summaries.find(
      (row) => row.location === location && row.version === version,
    );
    if (header === undefined) {
      return { meta: { changes: 0 } };
    }
    header.version = version + 1;
    header.document = document;
    return this.result(1);
  }

  private upsertCheck(row: ID1SummaryCheckRow): ID1RunResult {
    const stored = this.summaryChecks.find(
      (check) => check.location === row.location && check.checkName === row.checkName,
    );
    if (stored === undefined) {
      this.summaryChecks.push(row);
    } else {
      stored.document = row.document;
    }
    return this.result(1);
  }

  private deleteRuns(location: string, day: string): ID1RunResult {
    return this.deleteFrom(this.runs, (row) => row.location === location && row.startedAt < day);
  }

  private deleteFailuresBeyond(location: string, keptPerCheck: number): ID1RunResult {
    const newestFirst = this.failures
      .filter((row) => row.location === location)
      .sort(byColumn('startedAt'))
      .reverse();
    const seen = new Map<string, number>();
    const beyond = new Set<ID1FailureRow>();
    for (const row of newestFirst) {
      const count = (seen.get(row.checkName) ?? 0) + 1;
      seen.set(row.checkName, count);
      if (count > keptPerCheck) {
        beyond.add(row);
      }
    }
    return this.deleteFrom(this.failures, (row) => beyond.has(row));
  }

  private deleteFrom<R>(table: R[], isDeleted: (row: R) => boolean): ID1RunResult {
    const kept = table.filter((row) => !isDeleted(row));
    const changes = table.length - kept.length;
    table.splice(0, table.length, ...kept);
    return this.result(changes);
  }

  private result(changes: number): ID1RunResult {
    this.rowsWritten += changes;
    return { meta: { changes } };
  }
}
