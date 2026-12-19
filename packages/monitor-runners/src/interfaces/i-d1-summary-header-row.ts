/**
 * One row of `_stainlex_monitor_summary` (F48 M17, appendix §C.2 amendment of 2026-12-18): the commit record of a
 * location's summary.
 */
export interface ID1SummaryHeaderRow {
  /** The location. */
  location: string;
  /** The committed version: the only version whose chunk rows a reader reads, and the optimistic-concurrency token. */
  version: number;
  /** How many chunk rows that version has, so a reader can tell it has them all. */
  chunkCount: number;
}
