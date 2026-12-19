/**
 * A summary the dashboard could not read (F48 M17, appendix §E `Monitor/HistoryUnreadable`).
 */
export interface IDashboardUnavailableHistory {
  /** The `--history` value it was read from. */
  history: string;
  /** Why it could not be read, naming the cause and never the content. */
  problem: string;
}
