/**
 * The flags of `stainlex monitor daemon`, as commander parses them (F48, design §3.4).
 */
export interface IMonitorDaemonCommandOptions {
  /** `--dir`: the directory of the check files. */
  dir: string;
  /** `--state`: the state file. */
  state: string;
  /** `--environment <name>`: the environment to run in; absent for each check's own. */
  environment?: string;
  /** `--location <id>`: where the run reports it ran; absent for `STAINLEX_MONITOR_LOCATION`, else `default`. */
  location?: string;
  /** `--history <dir|s3://…|gs://…>`: where the run history is kept; absent for `STAINLEX_MONITOR_HISTORY`, else none. */
  history?: string;
  /** `--dashboard <prefix>`: where the dashboard site is rewritten after each run; absent for `STAINLEX_MONITOR_DASHBOARD`, else none. */
  dashboard?: string;
  /** `--no-excerpts` sets this to `false`: the rebuilt dashboard leaves response excerpts out; `true` when not given. */
  excerpts: boolean;
  /** `--concurrency <n>`: the most checks one run executes at once, a whole number from 1; `defaultMonitorConcurrency` when not given. */
  concurrency: number;
  /** `--label <text>`: the label the report and the Slack header carry; absent for the default. */
  label?: string;
}
