import {
  d1DayStatements,
  d1DayTableSql,
  d1HistoryStatements,
} from '../constants/d1-statements.constant.js';
import type { ID1AllResult } from '../interfaces/i-d1-all-result.js';
import type { ID1ClaimRow } from '../interfaces/i-d1-claim-row.js';
import type { ID1Database } from '../interfaces/i-d1-database.js';
import type { ID1FailureRow } from '../interfaces/i-d1-failure-row.js';
import type { ID1RunResult } from '../interfaces/i-d1-run-result.js';
import type { ID1RunRow } from '../interfaces/i-d1-run-row.js';
import type { ID1Statement } from '../interfaces/i-d1-statement.js';
import type { ID1SummaryChunkRow } from '../interfaces/i-d1-summary-chunk-row.js';
import type { ID1SummaryHeaderRow } from '../interfaces/i-d1-summary-header-row.js';
import { byColumn, selectFailuresBeyond } from './d1-row-selection.spec-support.js';
import { SqliteD1Database } from './sqlite-d1.spec-support.js';

/** What a bound statement runs with: its values, as text. */
type D1Values = string[];

/**
 * A D1 binding held in memory that answers exactly the statements of `d1HistoryStatements` and throws on any other, so
 * a drift between the store and the SQL constant fails a spec (F48 M17, task 1212).
 *
 * @remarks
 * The statements of the daily files (F50) run in SQLite, as their guards are SQL.
 *
 * It counts the rows each write changes, deletes included (the conservative reading of D1's billing), and a `batch`
 * runs its statements in order and stops at the first that rejects, leaving the earlier ones applied.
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
  /** `_stainlex_monitor_summary_chunk` rows. */
  readonly summaryChunks: ID1SummaryChunkRow[] = [];
  /** `_stainlex_monitor_claim` rows. */
  readonly claims: ID1ClaimRow[] = [];
  /** `_stainlex_monitor_day`; give another database to a spec whose D1 lacks the table. */
  dayTable = new SqliteD1Database(d1DayTableSql);
  /** A statement's SQL that rejects while set, as D1 does when a call fails midway; `null` for none. */
  failingSql: string | null = null;

  /**
   * @param sql - one of `d1HistoryStatements`.
   * @returns the statement.
   * @throws Error when the SQL is not one of `d1HistoryStatements`.
   */
  prepare(sql: string): ID1Statement {
    if (Object.values<string>(d1DayStatements).includes(sql)) {
      this.dayTable.isFailing = this.isFailing;
      return this.dayTable.prepare(sql);
    }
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
    if (statements.some((statement) => 'execute' in statement)) {
      return this.dayTable.batch(statements);
    }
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
      all: <T>() => this.guard(sql, () => this.select(sql, values) as ID1AllResult<T>),
      run: () => this.guard(sql, () => this.execute(sql, values)),
    };
  }

  private guard<T>(sql: string, action: () => T): Promise<T> {
    return this.isFailing || this.failingSql === sql
      ? Promise.reject(new Error('D1_ERROR: unavailable'))
      : Promise.resolve(action());
  }

  private select(
    sql: string,
    [location = '', second = '', kept = '0']: D1Values,
  ): ID1AllResult<object> {
    const committed = (chunk: ID1SummaryChunkRow): boolean =>
      this.summaries.some(
        (row) => row.location === chunk.location && row.version === chunk.version,
      );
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
        d1HistoryStatements.readSummaryChunks,
        (): object[] =>
          this.summaryChunks
            .filter((row) => row.location === location && row.version === Number(second))
            .sort((left, right) => left.chunkIndex - right.chunkIndex),
      ],
      [
        d1HistoryStatements.listSummaryChunks,
        (): object[] =>
          this.summaryChunks
            .filter(committed)
            .sort((left, right) => left.chunkIndex - right.chunkIndex)
            .sort(byColumn('location')),
      ],
      [
        d1HistoryStatements.readClaims,
        (): object[] =>
          this.claims
            .filter((row) => row.checkName === location)
            .sort((left, right) => right.seq - left.seq)
            .slice(0, Number(second)),
      ],
      [
        d1HistoryStatements.readFailureDetails,
        (): object[] =>
          this.failures
            .filter((row) => row.location === location && row.checkName === second)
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
    const writes = new Map<string, () => ID1RunResult>([
      ...this.recordWrites(values),
      ...this.summaryWrites(values),
      ...this.deleteWrites(values),
    ]);
    const write = writes.get(sql);
    if (write === undefined) {
      throw new Error(`InMemoryD1HistoryDatabase cannot run: ${sql}`);
    }
    return write();
  }

  private recordWrites(values: D1Values): Array<[string, () => ID1RunResult]> {
    const [first = '', second = '', third = '', fourth = '', fifth = ''] = values;
    return [
      [
        d1HistoryStatements.insertRun,
        (): ID1RunResult =>
          this.insertRun({ runId: first, location: second, startedAt: third, document: fourth }),
      ],
      [
        d1HistoryStatements.updateRun,
        (): ID1RunResult => {
          const stored = this.runs.find(({ runId }) => runId === first);
          if (stored !== undefined) {
            stored.document = second;
          }
          return this.result(stored === undefined ? 0 : 1);
        },
      ],
      [
        d1HistoryStatements.insertClaim,
        (): ID1RunResult =>
          this.insertClaim({ checkName: first, seq: Number(second), document: third }),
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
    ];
  }

  private summaryWrites(values: D1Values): Array<[string, () => ID1RunResult]> {
    const [first = '', second = '', third = '', fourth = ''] = values;
    return [
      [
        d1HistoryStatements.insertSummaryChunk,
        (): ID1RunResult =>
          this.insertChunk({
            location: first,
            version: Number(second),
            chunkIndex: Number(third),
            document: fourth,
          }),
      ],
      [
        d1HistoryStatements.insertSummaryHeader,
        (): ID1RunResult =>
          this.insertHeader({ location: first, version: 1, chunkCount: Number(second) }),
      ],
      [
        d1HistoryStatements.updateSummaryHeader,
        (): ID1RunResult => this.updateHeader(first, Number(second), Number(third)),
      ],
    ];
  }

  private deleteWrites(values: D1Values): Array<[string, () => ID1RunResult]> {
    const [first = '', second = ''] = values;
    return [
      [
        d1HistoryStatements.deleteSummaryChunksAbove,
        (): ID1RunResult =>
          this.deleteChunks(
            first,
            (version) => version > Number(second) && version !== this.committedVersion(first),
          ),
      ],
      [
        d1HistoryStatements.deleteSummaryChunksBefore,
        (): ID1RunResult => this.deleteChunks(first, (version) => version < Number(second)),
      ],
      [
        d1HistoryStatements.deleteSummaryChunksStale,
        (): ID1RunResult =>
          this.deleteChunks(first, (version) => {
            const committed = this.committedVersion(first);
            return committed !== null && version < committed;
          }),
      ],
      [d1HistoryStatements.deleteRunsBefore, (): ID1RunResult => this.deleteRuns(first, second)],
      [
        d1HistoryStatements.deleteFailuresBeyond,
        (): ID1RunResult => this.deleteFailuresBeyond(first, Number(second)),
      ],
    ];
  }

  private insertRun(row: ID1RunRow): ID1RunResult {
    return this.insertOnce(this.runs, row, ({ runId }) => runId === row.runId);
  }

  private insertFailure(row: ID1FailureRow): ID1RunResult {
    return this.insertOnce(
      this.failures,
      row,
      ({ runId, checkName }) => runId === row.runId && checkName === row.checkName,
    );
  }

  private insertClaim(row: ID1ClaimRow): ID1RunResult {
    return this.insertOnce(
      this.claims,
      row,
      ({ checkName, seq }) => checkName === row.checkName && seq === row.seq,
    );
  }

  private insertHeader(row: ID1SummaryHeaderRow): ID1RunResult {
    return this.insertOnce(this.summaries, row, ({ location }) => location === row.location);
  }

  /** Inserts a row unless one of its key exists. */
  private insertOnce<R>(table: R[], row: R, hasSameKey: (stored: R) => boolean): ID1RunResult {
    if (table.some(hasSameKey)) {
      return { meta: { changes: 0 } };
    }
    table.push(row);
    return this.result(1);
  }

  private insertChunk(row: ID1SummaryChunkRow): ID1RunResult {
    const exists = this.summaryChunks.some(
      (stored) =>
        stored.location === row.location &&
        stored.version === row.version &&
        stored.chunkIndex === row.chunkIndex,
    );
    if (exists) {
      throw new Error('D1_ERROR: UNIQUE constraint failed');
    }
    this.summaryChunks.push(row);
    return this.result(1);
  }

  private updateHeader(location: string, chunkCount: number, version: number): ID1RunResult {
    const header = this.summaries.find(
      (row) => row.location === location && row.version === version,
    );
    if (header === undefined) {
      return { meta: { changes: 0 } };
    }
    header.version = version + 1;
    header.chunkCount = chunkCount;
    return this.result(1);
  }

  private committedVersion(location: string): number | null {
    return this.summaries.find((row) => row.location === location)?.version ?? null;
  }

  private deleteChunks(
    location: string,
    isVersionDeleted: (version: number) => boolean,
  ): ID1RunResult {
    return this.deleteFrom(
      this.summaryChunks,
      (row) => row.location === location && isVersionDeleted(row.version),
    );
  }

  private deleteRuns(location: string, day: string): ID1RunResult {
    return this.deleteFrom(this.runs, (row) => row.location === location && row.startedAt < day);
  }

  private deleteFailuresBeyond(location: string, keptPerCheck: number): ID1RunResult {
    const beyond = selectFailuresBeyond(this.failures, location, keptPerCheck);
    return this.deleteFrom(this.failures, (row) => beyond.has(row));
  }

  private deleteFrom<R>(table: R[], isDeleted: (row: R) => boolean): ID1RunResult {
    const kept = table.filter((row) => !isDeleted(row));
    const before = table.splice(0, table.length, ...kept);
    return this.result(before.length - kept.length);
  }

  private result(changes: number): ID1RunResult {
    this.rowsWritten += changes;
    return { meta: { changes } };
  }
}
