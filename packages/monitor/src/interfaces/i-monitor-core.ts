import type { SchemaObject } from 'ajv';

import type { IDenoSetupListener } from './i-deno-setup-listener.js';
import type { IDenoSetupOutcome } from './i-deno-setup-outcome.js';
import type { IDenoSetupRequest } from './i-deno-setup-request.js';
import type { IMonitorBundleOutcome } from './i-monitor-bundle-outcome.js';
import type { IMonitorBundleRequest } from './i-monitor-bundle-request.js';
import type { IMonitorDashboardRequest } from './i-monitor-dashboard-request.js';
import type { IMonitorDaemonRequest } from './i-monitor-daemon-request.js';
import type { IMonitorExplanation } from './i-monitor-explanation.js';
import type { IMonitorGenerateRequest } from './i-monitor-generate-request.js';
import type { IMonitorInitRequest } from './i-monitor-init-request.js';
import type { IMonitorRunOnceRequest } from './i-monitor-run-once-request.js';
import type { IMonitorRunListener } from './i-monitor-run-listener.js';
import type { IMonitorRunReport } from './i-monitor-run-report.js';
import type { IMonitorRunRequest } from './i-monitor-run-request.js';
import type { IMonitorWriteOutcome } from './i-monitor-write-outcome.js';
import type { IRunscopeImportOutcome } from './i-runscope-import-outcome.js';
import type { IRunscopeImportRequest } from './i-runscope-import-request.js';

/**
 * The monitor, as core's `IStainlexCore.monitor` exposes it to every front end (F48, design §3.3, appendix D.2).
 */
export interface IMonitorCore {
  /** The JSON Schema of a check file (`monitor schema`). */
  readonly checkFileSchema: SchemaObject;

  /** The JSON Schema of the run report (`monitor schema --report`). */
  readonly runReportSchema: SchemaObject;

  /** The JSON Schema of `monitors/config.yml` (`monitor schema --settings`, M17 appendix §B). */
  readonly settingsFileSchema: SchemaObject;

  /**
   * Runs the selected checks once, posts to Slack and writes the state (`monitor run`, design §5).
   *
   * @param request - the checks, the state file, the report file, the environment and the build source.
   * @param signal - interrupts the run (the CLI's first SIGINT or SIGTERM): an interrupted run sends nothing and
   *   writes neither the state nor the report file (design §8.3).
   * @returns the run's report; a failed check is a result in it, never a rejection.
   * @throws MonitorCheckUnknownException (exit `2`) when a named check is not loaded.
   */
  run(request: IMonitorRunRequest, signal: AbortSignal): Promise<IMonitorRunReport>;

  /**
   * Runs the due checks once, the entry every serverless runner and `monitor serve` call (M16 appendix §A.2).
   *
   * @param request - the check directory, the state path, the report directory, the environment and the runner label.
   * @param signal - interrupts the run, as for {@link run}.
   * @returns the run's report; when a lease is held elsewhere, one with no results and `Monitor/RunLeaseHeld`.
   */
  runOnce(request: IMonitorRunOnceRequest, signal: AbortSignal): Promise<IMonitorRunReport>;

  /**
   * Runs every check when it is due, until `signal` aborts (`monitor daemon`, design §8.3).
   *
   * @param request - the state file, the environment and the build source.
   * @param onRun - receives each run's report.
   * @param signal - ends the daemon (the CLI's first SIGINT or SIGTERM): no new run starts, and the run in progress
   *   is abandoned, sending nothing and writing no state (design §8.3).
   * @returns once the daemon has ended.
   */
  daemon(
    request: IMonitorDaemonRequest,
    onRun: IMonitorRunListener,
    signal: AbortSignal,
  ): Promise<void>;

  /**
   * Writes the scheduled CI workflow, never over a file (`monitor init --ci`, appendix §G).
   *
   * @param request - the CI system, the check directory and the output path.
   * @returns what was written and the diagnostics.
   */
  init(request: IMonitorInitRequest): IMonitorWriteOutcome;

  /**
   * Converts Runscope tests to check files, never over a file (`monitor import runscope`, design §9).
   *
   * @param request - the export files or the bucket, the token variable and the output directory.
   * @returns what was written, the report text and each test's fidelity.
   */
  importRunscope(request: IRunscopeImportRequest): Promise<IRunscopeImportOutcome>;

  /**
   * Writes starter checks from the SDK model, never over a file (`monitor generate`, design §12).
   *
   * @param request - the build source and the output directory.
   * @returns what was written and the diagnostics.
   */
  generate(request: IMonitorGenerateRequest): Promise<IMonitorWriteOutcome>;

  /**
   * Writes a deployable bundle of the check directory for AWS Lambda or Cloudflare Workers, never over a file
   * (`monitor bundle`, M16 design §6).
   *
   * @param request - the target, the check directory, the output directory, the build source, the prebuilt runtimes
   *   and the seeded Deno.
   * @returns the paths written, the diagnostics (`Monitor/BundleScriptUnsupported`, `Monitor/BundleTooLarge` and the
   *   load's own among them) and the bundle's summary; a refused bundle writes nothing.
   */
  bundle(request: IMonitorBundleRequest): Promise<IMonitorBundleOutcome>;

  /**
   * Downloads the pinned Deno and caches the script libraries against the pinned lock (`monitor setup`, R2): the one
   * monitor method that uses the network on purpose (P8).
   *
   * @param request - the platform, the cache directory, the release URL, the registry and whether only the binary is
   *   wanted.
   * @param listener - hears each URL before it is fetched, so the CLI prints it first.
   * @param signal - interrupts the download; an interrupted setup writes nothing.
   * @returns the URLs fetched, the paths, whether it was already set up, and any `Monitor/Deno*` refusal; a refusal
   *   is a diagnostic, never a rejection.
   */
  setUpDeno(
    request: IDenoSetupRequest,
    listener: IDenoSetupListener,
    signal: AbortSignal,
  ): Promise<IDenoSetupOutcome>;

  /**
   * Explains each failed check of a run report (`monitor explain`, design §12).
   *
   * @param report - a `--format json` run report.
   * @returns one explanation per failed check.
   */
  explain(report: IMonitorRunReport): IMonitorExplanation;

  /**
   * Writes the static dashboard site from the run history (`monitor dashboard`, M17 design §4.7): `index.html` and one
   * `checks/<check>.html` per check, every value inline.
   *
   * @param request - the histories, the output prefix and whether response excerpts are shown.
   * @returns the pages planned and written, and `Monitor/HistoryUnreadable` or `Monitor/DashboardUnwritable`
   *   Warnings; an empty history writes an index saying no run is recorded.
   */
  dashboard(request: IMonitorDashboardRequest): Promise<IMonitorWriteOutcome>;
}
