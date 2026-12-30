/**
 * What the Lambda runner reads from its environment at cold start (F48, M16 appendix §D.1), checked once.
 */
export interface ILambdaRunnerConfig {
  /** `s3://<bucket>/monitor-state.json`. */
  statePath: string;
  /** `s3://<bucket>/reports`: the report of a run is `<reportDirectory>/<UTC start time>.html`. */
  reportDirectory: string;
  /** The named environment every check runs in, from `STAINLEX_MONITOR_ENVIRONMENT`; `null` for each check's own. */
  environmentName: string | null;
  /** Where the run history is kept, `s3://<bucket>/<prefix>` from `STAINLEX_MONITOR_HISTORY`; `null` keeps none. */
  history: string | null;
  /** Where the dashboard site is rewritten after each run, from `STAINLEX_MONITOR_DASHBOARD`; `null` writes none. */
  dashboard: string | null;
  /** Whether the dashboard holds response excerpts: `false` when `STAINLEX_MONITOR_NO_EXCERPTS` is `true`. */
  includesDashboardExcerpts: boolean;
  /** The Deno binary in the layer, from `STAINLEX_TOOLCHAIN_DENO`; `null` when the bundle has no scripts. */
  denoPath: string | null;
}
