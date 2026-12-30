/**
 * The flags of `stainlex monitor serve`, as commander parses them (F48, M16 design §8).
 */
export interface IMonitorServeCommandOptions {
  /** `--dir`: the directory of the check files. */
  dir: string;
  /** `--state`: a state file, or a `gs://<bucket>/<object>` path. */
  state: string;
  /** `--report-prefix`: a report directory, or a `gs://<bucket>/<prefix>` path; absent writes no report. */
  reportPrefix?: string;
  /** `--port`: the port to listen on; absent for the `PORT` variable. */
  port?: number;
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
