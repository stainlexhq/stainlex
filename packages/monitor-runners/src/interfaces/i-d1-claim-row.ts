/**
 * A row of `_stainlex_monitor_claim` (F48 M17, appendix §C.2 and §C.3): one quorum claim of a check.
 */
export interface ID1ClaimRow {
  /** The check's name. */
  checkName: string;
  /** The claim's sequence. */
  seq: number;
  /** The claim's text. */
  document: string;
}
