import type { IMonitorBuildSource } from './i-monitor-build-source.js';

/**
 * What a runner entry asks `runMonitorOnce` to run (F48, M16 appendix §A.2): the due checks of one directory, once.
 *
 * @remarks
 * Every run selects the due checks, at a one-minute runner interval, and posts to Slack: a scheduled invocation has
 * no flags. The repository root is `checkDirectory`.
 */
export interface IMonitorRunOnceRequest {
  /** The directory of the check files; a bundled path on the serverless runners. */
  checkDirectory: string;
  /** Where the state is kept: a path or key the run's `IMonitorStateStore` understands. */
  statePath: string;
  /** Where the HTML reports are kept, newest few; `null` writes none. */
  reportDirectory: string | null;
  /** The environment `{{env.NAME}}` reads: the runtime's variables, from `IRunnerEnvironment`. */
  environment: Readonly<Record<string, string>>;
  /** The named environment every check runs in, as `--env` is on the CLI; `null` for each check's own. */
  environmentName: string | null;
  /** The Slack card's and the report's `Runner` value, such as `AWS Lambda`. */
  runnerLabel: string;
  /** The `STAINLEX_MONITOR_LOCATION` or `--location` this run reports as, else `default` (design 2 §7.3). */
  location: string;
  /** The `--label` the report and the Slack header carry, or `null` for the default. */
  label: string | null;
  /**
   * Where the run keeps its history (M17 appendix §C.1), a value the runner parts' `createRunHistoryStore` takes:
   * `--history` or `STAINLEX_MONITOR_HISTORY`, or on Workers the name of the R2 binding; `null` keeps none.
   */
  history: string | null;
  /**
   * The `STAINLEX_MONITOR_DASHBOARD` prefix the dashboard site is rewritten under after each run (M17 design §4.7), in
   * the report store's form of a path; `null` writes none. It reads `history`, so it does nothing without one.
   */
  dashboard: string | null;
  /**
   * Whether the rebuilt dashboard's failure details show response excerpts; `false` under `--no-excerpts` (M17 names
   * page). Read only when `dashboard` is set.
   */
  includesDashboardExcerpts: boolean;
  /** The most checks the run executes at once, a whole number from 1; `defaultMonitorConcurrency` on the bundled runners. */
  concurrency: number;
  /** How long the runtime lets the run take before it kills it, in milliseconds; see `IMonitorRunRequest`. */
  hostTimeLimitMs: number;
  /** A fixed placeholder on the bundled runners, whose model comes from `BundledApiModelLoader`. */
  buildSource: IMonitorBuildSource;
}
