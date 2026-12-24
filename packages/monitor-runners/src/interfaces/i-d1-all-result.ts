/**
 * What a D1 statement's `all()` resolves to (F48 M17, facts G8): only the member the adapters read.
 */
export interface ID1AllResult<T> {
  /** The rows the statement matched, in the statement's order. */
  results: T[];
}
