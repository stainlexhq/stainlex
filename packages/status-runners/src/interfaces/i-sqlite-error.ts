/** The error `node:sqlite` throws for a failure SQLite itself reports; its `code` is `ERR_SQLITE_ERROR`. */
export interface ISqliteError extends Error {
  /** SQLite's extended result code; the lowest eight bits are the primary one (https://www.sqlite.org/rescode.html). */
  readonly errcode: number;
}
