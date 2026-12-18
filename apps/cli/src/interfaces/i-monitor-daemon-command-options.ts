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
  /** `--label <text>`: the label the report and the Slack header carry; absent for the default. */
  label?: string;
}
