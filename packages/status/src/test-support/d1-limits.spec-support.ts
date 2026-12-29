import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import type { IStatusDatabase } from '../ports/status-database.port.js';

/** The most values D1 binds in one query (https://developers.cloudflare.com/d1/platform/limits/). */
const mostBoundValues = 100;

/** Fails the test whose statement D1 would refuse. */
function assertWithinD1Limits({ sql, values }: IStatusStatement): void {
  if (values.length > mostBoundValues) {
    throw new Error(
      `D1 binds ${String(mostBoundValues)} values, not ${String(values.length)}: ${sql}`,
    );
  }
}

/**
 * Holds a database to D1's limit of bound values, so that a query too large for D1 fails on every adapter.
 *
 * @param database - the database under test.
 * @returns the same database, which rejects a statement with more values.
 */
export function holdToD1Limits(database: IStatusDatabase): IStatusDatabase {
  return {
    readAll: async <TRow>(statement: IStatusStatement): Promise<TRow[]> => {
      assertWithinD1Limits(statement);
      return database.readAll<TRow>(statement);
    },
    writeBatch: async (statements): Promise<number[]> => {
      statements.forEach(assertWithinD1Limits);
      return database.writeBatch(statements);
    },
    backUp: (): Promise<Uint8Array> => database.backUp(),
  };
}
