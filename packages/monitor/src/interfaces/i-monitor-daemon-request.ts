import type { IMonitorBuildSource } from './i-monitor-build-source.js';

/**
 * What `monitor daemon` asks the monitor to run, over and over (F48, appendix D.2, amended by appendix 2 §K.3).
 *
 * @remarks
 * `IMonitorRunRequest` less `names` and `isDueOnly`: the daemon runs every check when it is due. The start
 * directory is `buildSource.startDirectory`, its one copy (pre-flight C23).
 */
export interface IMonitorDaemonRequest {
  /** The directory of the check files (`--dir`, default `monitors`). */
  checkDirectory: string;
  /** The state file (`--state`, default `.stainlex/monitor-state.json`). */
  statePath: string;
  /** The `--environment` to run in, or `null` for each check's own. */
  environmentName: string | null;
  /** The `--location` or `STAINLEX_MONITOR_LOCATION` this run reports as, else `default` (design 2 §7.3). */
  location: string;
  /** The `--label` the report and the Slack header carry, or `null` for the default. */
  label: string | null;
  /**
   * The `--history` or `STAINLEX_MONITOR_HISTORY` the run keeps its history under (M17 appendix §C.1): a directory,
   * `s3://<bucket>/<prefix>` or `gs://<bucket>/<prefix>`, checked by the caller; `null` writes and reads no history.
   */
  history: string | null;
  /**
   * The `--dashboard` or `STAINLEX_MONITOR_DASHBOARD` prefix the dashboard site is rewritten under after each run
   * (M17 design §4.7), in the report store's form of a path; `null` writes none. It reads `history`, so it does
   * nothing without one.
   */
  dashboard: string | null;
  /**
   * Whether the rebuilt dashboard's failure details show response excerpts; `false` under `--no-excerpts` (M17 names
   * page). Read only when `dashboard` is set.
   */
  includesDashboardExcerpts: boolean;
  /** The most checks the run executes at once (`--concurrency`, default `defaultMonitorConcurrency`), a whole number from 1. */
  concurrency: number;
  /** The CI runner's interval (`--runner-interval`) in milliseconds, or `null` when there is none. */
  runnerIntervalMs: number | null;
  /** Whether to post to Slack; `false` under `--no-notify`. */
  isNotifying: boolean;
  /**
   * The repository root, as a resolved path, that each check's `editCheckPaths` entry is made relative to: the caller
   * computes it (`GITHUB_WORKSPACE`, else `CI_PROJECT_DIR`, else the start directory), so the run path does no path
   * resolution of its own. The bundled runners pass the check directory.
   */
  repositoryRoot: string;
  /** The process environment core passes in, which `{{env.NAME}}` reads (appendix §H row 4). */
  environment: Readonly<Record<string, string>>;
  /**
   * The Slack card's and the HTML report's `Runner` value, such as `AWS Lambda` from a serverless runner's entry
   * (M16 design §10); `null` under the CLI, which detects CI or the host from the environment.
   */
  runnerLabel: string | null;
  /** Where the SDK model comes from, for `call` steps and `matchesSchema`. */
  buildSource: IMonitorBuildSource;
}
