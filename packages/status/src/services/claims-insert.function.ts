import type { IStatusStatement } from '../interfaces/i-status-statement.js';

/**
 * Makes the statement that puts the claims of an import on record (F50, design part 1 §4.3).
 *
 * @param claimsJson - a list in JSON of what `IComponentClaim` has, each with `claimedBy`.
 * @returns the statement.
 */
export function toClaimsInsert(claimsJson: string): IStatusStatement {
  return {
    sql: `INSERT INTO componentClaim (componentId, claimedBy, status, startedAt, endedAt, isImported)
  SELECT value ->> 'componentId', value ->> 'claimedBy', value ->> 'status', value ->> 'startedAt', value ->> 'endedAt', 1
  FROM json_each(?1) ORDER BY key`,
    values: [claimsJson],
  };
}
