import type { ID1FailureRow } from '../interfaces/i-d1-failure-row.js';

/** Orders rows by one text column, as D1's binary collation does for ASCII. */
export function byColumn<R>(column: keyof R): (left: R, right: R) => number {
  return (left, right) => String(left[column]).localeCompare(String(right[column]), 'en');
}

/** The failure rows of a location beyond each check's newest `keptPerCheck`, as `deleteFailuresBeyond` picks them. */
export function selectFailuresBeyond(
  failures: readonly ID1FailureRow[],
  location: string,
  keptPerCheck: number,
): ReadonlySet<ID1FailureRow> {
  const newestFirst = failures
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
  return beyond;
}
