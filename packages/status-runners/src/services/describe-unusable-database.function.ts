import type { ISqliteError } from '../interfaces/i-sqlite-error.js';

/** What SQLite's primary result codes mean for the file as a whole (https://www.sqlite.org/rescode.html). */
const reasonsBySqliteCode: ReadonlyMap<number, string> = new Map([
  [5, 'another process has locked it'],
  [8, 'it, or the disk it is on, cannot be written'],
  [10, 'the disk failed to read or write it'],
  [11, 'it is damaged'],
  [13, 'the disk is full'],
  [14, 'it cannot be opened'],
  [26, 'it is damaged, or is not a database'],
]);

/** @returns whether SQLite reported the error. */
function isSqliteError(error: unknown): error is ISqliteError {
  return error instanceof Error && 'errcode' in error && typeof error.errcode === 'number';
}

/**
 * Says what an error of taking a file out of WAL mode tells about it.
 *
 * @param error - what `node:sqlite` threw.
 * @returns whether somebody has the file open, or whether it is damaged; `null` when the error says neither.
 */
export function readUseOfFile(error: unknown): 'inUse' | 'damaged' | null {
  const code = isSqliteError(error) ? error.errcode & 0xff : 0;
  if (code === 5) return 'inUse';
  return code === 11 || code === 26 ? 'damaged' : null;
}

/**
 * Says what an error means for the database file.
 *
 * @param error - what `node:sqlite` threw.
 * @returns why the file cannot be used, or `null` when the error is about one statement and not about the file.
 */
export function describeUnusableDatabase(error: unknown): string | null {
  return isSqliteError(error) ? (reasonsBySqliteCode.get(error.errcode & 0xff) ?? null) : null;
}
