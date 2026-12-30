import {
  BundledApiModelLoader,
  GlobalClock,
  GlobalMonotonicClock,
  GlobalRandom,
  GlobalTimer,
  HeartbeatStatus,
  InMemoryMonitorFileSource,
  PrecompiledValidatorSource,
  RefusingMailTransport,
  RefusingScriptSandbox,
  WebhookSlackNotifier,
  bundledCheckDirectory,
  createAlertChannel,
  heartbeatFailedCode,
  runLeaseHeldCode,
  runMonitorOnce,
  runnerLabels,
  summariseRunOnce,
  type IApiModelLoader,
  type IHttpRequester,
  type IMonitorDataModule,
  type IMonitorRunnerParts,
  type IRunOnceSummary,
} from '@stainlex/monitor';
import { specPointerService } from '@stainlex/openapi';
import { YamlSourceService } from '@stainlex/source-positions';

import { ajvRuntimeHelpers } from '../constants/ajv-runtime-helpers.constant.js';
import { bundledBuildSource, bundledReportsPrefix } from '../constants/bundled-runner.constant.js';
import { runnerEnvironmentVariables } from '../constants/runner-environment.constant.js';
import {
  workersD1HistoryLocation,
  workersHostTimeLimitMs,
  workersHistoryLocation,
  workersMonitorConcurrency,
  workersStatePath,
} from '../constants/workers-runner.constant.js';
import type { ID1Database } from '../interfaces/i-d1-database.js';
import type { IMonitorWorkerEnv } from '../interfaces/i-monitor-worker-env.js';
import type { IWorkersBuckets } from '../interfaces/i-workers-buckets.js';
import type { IWorkersScheduledModule } from '../interfaces/i-workers-scheduled-module.js';
import { D1MonitorStateStore } from './d1.monitor-state-store.js';
import { D1RunHistoryStore } from './d1.run-history-store.js';
import { D1RunLease } from './d1.run-lease.js';
import { readIncludesDashboardExcerpts } from './dashboard-excerpts.function.js';
import { readDashboardPrefix } from './dashboard-prefix.function.js';
import { R2RunHistoryStore } from './r2.run-history-store.js';
import { R2RunReportStore } from './r2.run-report-store.js';
import { readEnvironmentName } from './environment-name.function.js';
import { readMonitorLocation } from './location.function.js';
import { WorkerBindingRunnerEnvironment } from './worker-binding.runner-environment.js';

/**
 * Reads one binding `wrangler.toml` must declare.
 *
 * @param binding - the binding, or `undefined` when the deploy left it out.
 * @param name - the binding's name.
 * @returns the binding.
 * @throws Error naming the binding when it is missing.
 */
function requireBinding<T>(binding: T | undefined, name: string): T {
  if (binding === undefined) {
    throw new Error(`${name} is not bound: declare it in wrangler.toml as the template does`);
  }
  return binding;
}

/**
 * Builds the run path's parts over the bundle and one invocation's bindings (F48, M16 appendix §A.4).
 *
 * @param data - the bundle's data module.
 * @param database - the D1 binding, for the state and the run lease.
 * @param buckets - the R2 bindings: the reports', and the history's or `undefined` when it is not bound.
 * @param httpRequester - makes every check step's request and the Slack posts.
 * @returns the parts: the D1 state store and lease, the R2 report store, the R2 or D1 history store, the pre-compiled
 *   validators only, and the refusing script sandbox, as a Workers bundle never holds a script.
 */
function createWorkersRunnerParts(
  data: IMonitorDataModule,
  database: ID1Database,
  buckets: IWorkersBuckets,
  httpRequester: IHttpRequester,
): IMonitorRunnerParts {
  const clock = new GlobalClock();
  const validatorSource = new PrecompiledValidatorSource(
    data.createPrecompiledValidators(ajvRuntimeHelpers),
  );
  const noApiModelLoader: IApiModelLoader = { load: () => Promise.resolve(null) };
  const createMailTransport = (): RefusingMailTransport => new RefusingMailTransport();
  const slackNotifier = new WebhookSlackNotifier(httpRequester);
  return {
    clock,
    monotonicClock: new GlobalMonotonicClock(),
    httpRequester,
    slackNotifier,
    alertChannels: (name, config) =>
      createAlertChannel(name, config, {
        slackNotifier,
        httpRequester,
        clock,
        createMailTransport,
      }),
    stateStore: new D1MonitorStateStore(database, validatorSource, clock),
    reportStore: new R2RunReportStore(buckets.reportBucket),
    createRunHistoryStore: () =>
      buckets.historyBucket === undefined
        ? new D1RunHistoryStore(database)
        : new R2RunHistoryStore(buckets.historyBucket, ''),
    scriptSandbox: new RefusingScriptSandbox(),
    fileSource: new InMemoryMonitorFileSource(data.files),
    timer: new GlobalTimer(),
    yamlSourceService: new YamlSourceService(),
    specPointerService,
    generatorVersion: data.cliVersion,
    loadApiModel:
      data.apiModel === null ? noApiModelLoader : new BundledApiModelLoader(data.apiModel),
    validatorSource,
    runLease: new D1RunLease(database),
    random: new GlobalRandom(),
  };
}

/**
 * Reads where the reports go: the report path the Slack card shows names the bucket by `STAINLEX_MONITOR_REPORT_BUCKET_NAME`, or
 * by the binding when the deploy leaves that unset or empty.
 *
 * @param variables - the Worker's string variables.
 * @returns `r2://<bucket>/reports`.
 * @throws Error naming the variable, never its value, when it holds a `/`, as the Lambda runner refuses its bucket.
 */
function readReportDirectory(variables: Readonly<Record<string, string>>): string {
  const { reportBucket, reportBucketName } = runnerEnvironmentVariables;
  const bucketName = variables[reportBucketName] ?? '';
  if (bucketName.includes('/')) {
    throw new Error(`${reportBucketName} is not a bucket name: it must hold no "/"`);
  }
  return `r2://${bucketName === '' ? reportBucket : bucketName}/${bundledReportsPrefix}`;
}

/**
 * Reads where a Workers run keeps its history (F48 M17, appendix §C.1 and §C.2): the R2 binding
 * `STAINLEX_MONITOR_HISTORY_BUCKET` when it is bound, else the D1 binding when `STAINLEX_MONITOR_HISTORY` is
 * `d1://STAINLEX_MONITOR_DB`, else none.
 *
 * @param buckets - the R2 bindings.
 * @param variables - the Worker's string variables.
 * @returns the history value the run's `createRunHistoryStore` takes; `null` keeps no history.
 * @throws Error naming the variables, never a value, when both are set, or when the variable is any other value.
 */
function readWorkersHistory(
  buckets: IWorkersBuckets,
  variables: Readonly<Record<string, string>>,
): string | null {
  const { history: historyVariable, historyBucket } = runnerEnvironmentVariables;
  const history = variables[historyVariable] ?? '';
  const isBucketBound = buckets.historyBucket !== undefined;
  if (isBucketBound && history !== '') {
    throw new Error(
      `${historyBucket} and ${historyVariable} are both set: keep the history in one`,
    );
  }
  if (isBucketBound) {
    return workersHistoryLocation;
  }
  if (history === '') {
    return null;
  }
  if (history !== workersD1HistoryLocation) {
    throw new Error(
      `${historyVariable} is not ${workersD1HistoryLocation}: on Workers bind ${historyBucket} for R2 instead`,
    );
  }
  return history;
}

/**
 * Runs the bundle's due checks once over one invocation's `env`.
 *
 * @param data - the bundle's data module.
 * @param env - the Worker's bindings and variables.
 * @param httpRequester - makes every request.
 * @returns the run's totals.
 * @throws Error naming the binding or variable, never a value, when the D1 or R2 binding is missing or
 *   `STAINLEX_MONITOR_REPORT_BUCKET_NAME` is not a bucket name, the history is set twice or to another value, or
 *   `STAINLEX_MONITOR_NO_EXCERPTS` is not `true` or `false`;
 *   nothing has run then.
 */
async function runScheduled(
  data: IMonitorDataModule,
  env: IMonitorWorkerEnv,
  httpRequester: IHttpRequester,
): Promise<IRunOnceSummary> {
  const { stateDatabase, reportBucket, historyBucket } = runnerEnvironmentVariables;
  const database = requireBinding(env[stateDatabase], stateDatabase);
  const buckets: IWorkersBuckets = {
    reportBucket: requireBinding(env[reportBucket], reportBucket),
    historyBucket: env[historyBucket],
  };
  const variables = new WorkerBindingRunnerEnvironment(env).read();
  const report = await runMonitorOnce(
    {
      checkDirectory: bundledCheckDirectory,
      statePath: workersStatePath,
      reportDirectory: readReportDirectory(variables),
      environment: variables,
      environmentName: readEnvironmentName(variables),
      location: readMonitorLocation(variables),
      history: readWorkersHistory(buckets, variables),
      dashboard: readDashboardPrefix(variables),
      includesDashboardExcerpts: readIncludesDashboardExcerpts(variables),
      concurrency: workersMonitorConcurrency,
      hostTimeLimitMs: workersHostTimeLimitMs,
      runnerLabel: runnerLabels.cloudflareWorkers,
      label: null,
      buildSource: bundledBuildSource,
    },
    createWorkersRunnerParts(data, database, buckets, httpRequester),
    new AbortController().signal,
  );
  return summariseRunOnce(report);
}

/**
 * Runs the due checks and logs an anomaly no Slack card reports: one `console.error` line, which Workers keeps in the
 * Worker's logs, holding only `Monitor/RunLeaseHeld`, `Monitor/HeartbeatFailed` or the failed run's error name, never
 * a message or a value.
 *
 * @param data - the bundle's data module.
 * @param env - the Worker's bindings and variables.
 * @param httpRequester - makes every request.
 * @returns the run's totals.
 * @throws what the run throws, once logged.
 */
async function runAndLogAnomaly(
  data: IMonitorDataModule,
  env: IMonitorWorkerEnv,
  httpRequester: IHttpRequester,
): Promise<IRunOnceSummary> {
  try {
    const summary = await runScheduled(data, env, httpRequester);
    if (summary.isLeaseHeld) {
      console.error(runLeaseHeldCode);
    }
    if (summary.heartbeat === HeartbeatStatus.failed) {
      console.error(heartbeatFailedCode);
    }
    return summary;
  } catch (error) {
    console.error(`Monitor run failed: ${error instanceof Error ? error.name : typeof error}`);
    throw error;
  }
}

/**
 * Builds the Cloudflare Workers module (F48, M16 appendix §A.4): the default export of the Workers runtime.
 *
 * @remarks
 * The bindings arrive with each invocation, so the parts are built per invocation. The run is handed to
 * `context.waitUntil` (facts G10), so the invocation lives until it settles and a rejection is its recorded status.
 * The D1 lease keeps two overlapping triggers from both running: a run that does not get it runs nothing, posts
 * nothing and raises `Monitor/RunLeaseHeld`, logged as one line. Nothing here times work: Workers' clocks advance only on I/O (facts G12).
 *
 * @param data - the bundle's `monitor-data.mjs`.
 * @param httpRequester - makes every check step's request and the Slack posts.
 * @returns the module: each cron trigger runs the bundle's due checks once, posts to Slack, writes the state to D1 and
 *   the report to R2, keeping the newest 20 reports.
 */
export function createWorkersModule(
  data: IMonitorDataModule,
  httpRequester: IHttpRequester,
): IWorkersScheduledModule {
  return {
    scheduled(_controller, env, context): void {
      context.waitUntil(runAndLogAnomaly(data, env, httpRequester));
    },
  };
}
