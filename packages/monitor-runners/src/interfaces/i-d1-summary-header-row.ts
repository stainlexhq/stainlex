/**
 * One row of `_stainlex_monitor_summary` (F48 M17, appendix §C.2): a location's summary without its checks.
 */
export interface ID1SummaryHeaderRow {
  /** The location. */
  location: string;
  /** The row's version, raised by each write; the optimistic-concurrency token. */
  version: number;
  /** The summary's text with an empty `checks` list. */
  document: string;
}
