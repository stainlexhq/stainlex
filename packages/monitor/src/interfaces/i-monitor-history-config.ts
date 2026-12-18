/**
 * The `history:` of `monitors/config.yml` (F48, M17 appendix §B, design §4.6): how much run history is kept.
 */
export interface IMonitorHistoryConfig {
  /** Whole UTC days of run records kept, 1 to 400; defaults to 30. */
  keepDays?: number;
  /** Failure details kept per check and location, 0 to 1,000; defaults to 100. */
  failureDetailKept?: number;
}
