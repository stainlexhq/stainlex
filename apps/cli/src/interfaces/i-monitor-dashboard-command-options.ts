/**
 * The flags of `stainlex monitor dashboard`, as commander parses them (F48 M17, design §4.7).
 */
export interface IMonitorDashboardCommandOptions {
  /** `--history <store>`, repeatable and required: every history read, in the order given. */
  history: string[];
  /** `--out <dir|prefix>`, required: where the site is written. */
  out: string;
  /** `--no-excerpts` sets this to `false`; `true` when not given. */
  excerpts: boolean;
}
