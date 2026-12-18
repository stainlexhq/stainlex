/**
 * One row of `_stainlex_monitor_summary_check` (F48 M17, appendix §C.2 with facts G4): one check of a location's
 * summary, kept in its own row so no row nears D1's 2,000,000-byte limit.
 */
export interface ID1SummaryCheckRow {
  /** The location. */
  location: string;
  /** The check's name. */
  checkName: string;
  /** The check's summary as compact JSON. */
  document: string;
}
