/**
 * The flags of `stainlex monitor run`, as commander parses them (F48, design §3.4).
 */
export interface IMonitorRunCommandOptions {
  /** `--dir`: the directory of the check files. */
  dir: string;
  /** `--state`: the state file. */
  state: string;
  /** `--due`: run only the checks whose schedule is due; `false` when not given. */
  due: boolean;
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
  /** `--label <text>`: the label the report and the Slack header carry; absent for the default. */
  label?: string;
  /** `--concurrency <n>`: the most checks one run executes at once, a whole number from 1; `defaultMonitorConcurrency` when not given. */
  concurrency: number;
  /** `--runner-interval <d>`: the CI runner's interval in milliseconds, already parsed; absent when there is none. */
  runnerInterval?: number;
  /** `--no-notify` sets this to `false`; `true` when not given. */
  notify: boolean;
  /** `--report-file <file>`: the HTML run report, by default `.stainlex/monitor-report.html`; `false` under `--no-report-file`. */
  reportFile: string | false;
}
