import type { ID1DocumentRow } from './i-d1-document-row.js';

/**
 * One row of `_stainlex_monitor_run` (F48 M17, appendix §C.2): an immutable run record.
 */
export interface ID1RunRow extends ID1DocumentRow {
  /** The run's id, the primary key. */
  runId: string;
  /** Where the run ran. */
  location: string;
  /** When the run started, ISO 8601 UTC. */
  startedAt: string;
}
