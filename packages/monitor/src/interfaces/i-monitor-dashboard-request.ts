/**
 * What `monitor dashboard` asks for (F48 M17, design §4.7, G-6 (a), G-7 (a)).
 */
export interface IMonitorDashboardRequest {
  /** Every `--history` value, in the order given: a directory today, a store URL once routing lands (task 1213). */
  histories: readonly string[];
  /** The `--out` directory or store prefix the site is written under. */
  outputPrefix: string;
  /** Whether failure details show their response excerpts; `false` under `--no-excerpts`. */
  includesExcerpts: boolean;
}
