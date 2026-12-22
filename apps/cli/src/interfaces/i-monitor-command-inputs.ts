import type { IMonitorBuildSource } from '@stainlex/monitor';

import type { ICliOptions } from './i-cli-options.js';

/**
 * What every `monitor` subcommand takes from the group: the two inputs they all fill the same way (F48, design §3.4).
 */
export interface IMonitorCommandInputs {
  /**
   * Fills the build source from the global `--config` and `--spec` flags and the run's start directory.
   *
   * @param globals - the global flags.
   * @returns the source; the start directory is its one copy (pre-flight C23).
   */
  toBuildSource(globals: ICliOptions): IMonitorBuildSource;

  /**
   * Reads stainlex's own environment, which `{{env.NAME}}` and `--token-env` read.
   *
   * @returns the variables that are set.
   */
  resolveEnvironment(): Readonly<Record<string, string>>;

  /**
   * Resolves the location a run reports, and refuses one outside the location pattern.
   *
   * @param flag - the `--location` value; `undefined` when the flag is not given.
   * @returns the flag, else `STAINLEX_MONITOR_LOCATION`, else `default`.
   * @throws MonitorLocationInvalidException, a usage error (exit `2`), when it is outside the pattern.
   */
  resolveLocation(flag: string | undefined): string;

  /**
   * Resolves where a run keeps its history, and refuses a value of no form `--history` takes.
   *
   * @param flag - the `--history` value; `undefined` when the flag is not given.
   * @returns the flag, else `STAINLEX_MONITOR_HISTORY`, else `null`: no history is written or read.
   * @throws MonitorHistoryInvalidException, a usage error (exit `2`), when it is not a directory, an
   *   `s3://<bucket>/<prefix>` path or a `gs://<bucket>/<prefix>` path.
   */
  resolveHistory(flag: string | undefined): string | null;

  /**
   * Resolves where a run rewrites the dashboard site.
   *
   * @param flag - the `--dashboard` value; `undefined` when the flag is not given.
   * @param history - the run's resolved history, from {@link IMonitorCommandInputs.resolveHistory}.
   * @returns the flag, else `STAINLEX_MONITOR_DASHBOARD`, else `null`: no dashboard is written.
   * @throws MonitorDashboardNeedsHistoryException, a usage error (exit `2`), when a dashboard is named and `history` is
   *   `null`: the site is built from the history.
   */
  resolveDashboard(flag: string | undefined, history: string | null): string | null;

  /**
   * Resolves the repository root that Slack's Edit check links are relative to.
   *
   * @returns `GITHUB_WORKSPACE`, else `CI_PROJECT_DIR`, else the start directory, resolved against the start directory.
   */
  resolveRepositoryRoot(): string;
}
