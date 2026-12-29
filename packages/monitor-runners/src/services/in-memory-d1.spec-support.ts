import { d1Statements } from '../constants/d1-statements.constant.js';
import type { ID1Database } from '../interfaces/i-d1-database.js';
import type { ID1AllResult } from '../interfaces/i-d1-all-result.js';
import type { ID1RunResult } from '../interfaces/i-d1-run-result.js';
import type { ID1Statement } from '../interfaces/i-d1-statement.js';

/** The longest statement D1 takes, in bytes; a bound value has its own limit (raw 14 G4, D1-LIM). */
const statementMaxBytes = 100_000;

/** The largest string or row D1 takes, in bytes (raw 14 G4, D1-LIM). */
const valueMaxBytes = 2_000_000;

/**
 * A D1 binding held in memory that answers exactly the statements of `d1Statements` and throws on any other, so a
 * drift between the adapters and the SQL constant fails a spec (F48, M16 task 1030).
 */
export class InMemoryD1Database implements ID1Database {
  /** The state document, or `null` before the first write. */
  document: string | null = null;
  /** The lease holder, as `monitor-d1-schema.sql` seeds it. */
  leaseHolder = '';
  /** The lease deadline in epoch milliseconds, as the schema seeds it. */
  leaseExpiresAt = 0;
  /** Rows written so far, the free tier's counter. */
  rowsWritten = 0;
  /** Makes every state write reject, as D1 does when it is unavailable. */
  isFailingWrites = false;
  /** Makes every state read reject, as D1 does when it is unavailable. */
  isFailingReads = false;

  /**
   * Prepares one of the known statements.
   *
   * @param sql - the SQL; one of `d1Statements`.
   * @returns the statement.
   * @throws Error when the SQL is not one of `d1Statements`.
   */
  prepare(sql: string): ID1Statement {
    if (!Object.values<string>(d1Statements).includes(sql)) {
      throw new Error(`InMemoryD1Database does not answer: ${sql}`);
    }
    if (Buffer.byteLength(sql) > statementMaxBytes) {
      throw new Error('D1_ERROR: statement too long: SQLITE_TOOBIG');
    }
    return this.statement(sql, []);
  }

  /**
   * @throws Error always: the state store and the lease never batch.
   */
  batch(): Promise<ID1RunResult[]> {
    return Promise.reject(new Error('InMemoryD1Database does not batch'));
  }

  private statement(sql: string, values: Array<string | number>): ID1Statement {
    return {
      bind: (...bound) => this.statement(sql, bound),
      first: <T>(column: string) => this.readColumn<T>(sql, column),
      all: <T>(): Promise<ID1AllResult<T>> =>
        Promise.reject(new Error(`InMemoryD1Database cannot read rows with: ${sql}`)),
      run: () => this.execute(sql, values),
    };
  }

  private readColumn<T>(sql: string, column: string): Promise<T | null> {
    if (this.isFailingReads) {
      return Promise.reject(new Error('D1_ERROR: unavailable'));
    }
    if (sql !== d1Statements.readState || column !== 'document') {
      return Promise.reject(new Error(`InMemoryD1Database cannot read ${column} with: ${sql}`));
    }
    // The spec fake holds the one text column as a string, which is the T the store asks for.
    return Promise.resolve(this.document as T | null);
  }

  private execute(sql: string, values: Array<string | number>): Promise<ID1RunResult> {
    if (sql === d1Statements.writeState) {
      return this.writeDocument(String(values[0]));
    }
    if (sql === d1Statements.takeLease) {
      return Promise.resolve(
        this.takeLease(String(values[0]), Number(values[1]), Number(values[2])),
      );
    }
    return Promise.resolve(this.giveBackLease(String(values[0])));
  }

  private writeDocument(document: string): Promise<ID1RunResult> {
    if (this.isFailingWrites) {
      return Promise.reject(new Error('D1_ERROR: unavailable'));
    }
    if (Buffer.byteLength(document) > valueMaxBytes) {
      return Promise.reject(new Error('D1_ERROR: string or blob too big: SQLITE_TOOBIG'));
    }
    this.document = document;
    return Promise.resolve(this.result(1));
  }

  private takeLease(holder: string, expiresAt: number, now: number): ID1RunResult {
    const isFree = this.leaseExpiresAt <= now;
    if (isFree) {
      this.leaseHolder = holder;
      this.leaseExpiresAt = expiresAt;
    }
    return this.result(isFree ? 1 : 0);
  }

  private giveBackLease(holder: string): ID1RunResult {
    const isHolder = this.leaseHolder === holder;
    if (isHolder) {
      this.leaseExpiresAt = 0;
    }
    return this.result(isHolder ? 1 : 0);
  }

  private result(changes: number): ID1RunResult {
    this.rowsWritten += changes;
    return { meta: { changes } };
  }
}
