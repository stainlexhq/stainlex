import { DatabaseSync } from 'node:sqlite';

import type { ID1AllResult } from '../interfaces/i-d1-all-result.js';
import type { ID1Database } from '../interfaces/i-d1-database.js';
import type { ID1RunResult } from '../interfaces/i-d1-run-result.js';
import type { ID1Statement } from '../interfaces/i-d1-statement.js';

/** The most values D1 binds to one statement, and the most bytes in one value. */
const boundValuesMax = 100;
const boundValueBytesMax = 2_000_000;

/** A statement and its values, which `batch` runs itself. */
interface ISqliteD1Statement extends ID1Statement {
  execute(): ID1RunResult;
}

/**
 * A D1 binding over SQLite in memory, for specs whose SQL must really run (F50): D1 is SQLite, answers its errors as
 * `D1_ERROR: ...` and runs a `batch` as one transaction (D1-BATCH).
 */
export class SqliteD1Database implements ID1Database {
  /** How many rows the writes changed. */
  rowsWritten = 0;

  /** How many queries were made; each statement of a batch is one. */
  queries = 0;

  /** Runs before each batch, as another Worker's write between this one's read and its batch does; `null` for none. */
  beforeBatch: (() => Promise<void>) | null = null;

  /** Makes every query reject, as D1 does when it is unavailable. */
  isFailing = false;

  /** Makes the next batch land and its answer be lost. */
  isNextAnswerLost = false;

  private readonly database = new DatabaseSync(':memory:');

  /** @param schema - the statements that make its tables; empty for a database without them. */
  constructor(schema: string) {
    this.database.exec(schema);
  }

  /**
   * @param sql - a statement to run outside the store, such as the one a person is told to run.
   */
  exec(sql: string): void {
    this.database.exec(sql);
  }

  /**
   * @param sql - a query a spec asks beside the store.
   * @returns its rows.
   */
  select<T>(sql: string): T[] {
    return this.database.prepare(sql).all() as T[];
  }

  /** @inheritdoc */
  prepare(sql: string): ID1Statement {
    return this.statement(sql, []);
  }

  /** @inheritdoc */
  async batch(statements: ID1Statement[]): Promise<ID1RunResult[]> {
    const hook = this.beforeBatch;
    this.beforeBatch = null;
    await hook?.();
    this.database.exec('BEGIN');
    try {
      const results = statements.map((statement) => (statement as ISqliteD1Statement).execute());
      this.database.exec('COMMIT');
      if (this.isNextAnswerLost) {
        this.isNextAnswerLost = false;
        throw new Error('D1_ERROR: Network connection lost.');
      }
      return results;
    } catch (error) {
      if (this.database.isTransaction) {
        this.database.exec('ROLLBACK');
      }
      throw error;
    }
  }

  private statement(sql: string, values: Array<string | number>): ISqliteD1Statement {
    const attempt = <T>(run: () => T): T => {
      this.queries += 1;
      if (this.isFailing) {
        throw new Error('D1_ERROR: unavailable');
      }
      try {
        return run();
      } catch (error) {
        throw new Error(`D1_ERROR: ${error instanceof Error ? error.message : ''}: SQLITE_ERROR`, {
          cause: error,
        });
      }
    };
    const execute = (): ID1RunResult =>
      attempt(() => {
        const changes = Number(this.database.prepare(sql).run(...values).changes);
        this.rowsWritten += changes;
        return { meta: { changes } };
      });
    return {
      execute,
      bind: (...bound): ID1Statement => {
        if (
          bound.length > boundValuesMax ||
          bound.some((value) => Buffer.byteLength(String(value)) > boundValueBytesMax)
        ) {
          throw new Error('D1_ERROR: too many values or a value too long');
        }
        return this.statement(sql, bound);
      },
      first: async <T>(column: string): Promise<T | null> => {
        const row = attempt(() => this.database.prepare(sql).get(...values));
        return Promise.resolve((row?.[column] ?? null) as T | null);
      },
      all: async <T>(): Promise<ID1AllResult<T>> =>
        Promise.resolve(
          attempt(() => ({ results: this.database.prepare(sql).all(...values) as T[] })),
        ),
      run: async () => Promise.resolve(execute()),
    };
  }
}
