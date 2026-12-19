import type { ID1RunRow } from './i-d1-run-row.js';

/**
 * One row of `_stainlex_monitor_failure` (F48 M17, appendix §C.2): a failed check's detail, keyed by run and check.
 */
export interface ID1FailureRow extends ID1RunRow {
  /** The failed check's name. */
  checkName: string;
}
