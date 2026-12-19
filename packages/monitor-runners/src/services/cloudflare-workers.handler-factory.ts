import {
  BundledApiModelLoader,
  GlobalClock,
  GlobalMonotonicClock,
  GlobalRandom,
  GlobalTimer,
  InMemoryMonitorFileSource,
  PrecompiledValidatorSource,
  RefusingScriptSandbox,
  WebhookSlackNotifier,
  bundledCheckDirectory,
  createAlertChannel,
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
import { workersHistoryLocation, workersStatePath } from '../constants/workers-runner.constant.js';
import type { ID1Database } from '../interfaces/i-d1-database.js';
import type { IMonitorWorkerEnv } from '../interfaces/i-monitor-worker-env.js';
import type { IWorkersBuckets } from '../interfaces/i-workers-buckets.js';
import type { IWorkersScheduledModule } from '../interfaces/i-workers-scheduled-module.js';
import { D1MonitorStateStore } from './d1.monitor-state-store.js';
import { D1RunLease } from './d1.run-lease.js';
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
 * @returns the parts: the D1 state store and lease, the R2 report store, the R2 history store, the pre-compiled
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
  const slackNotifier = new WebhookSlackNotifier(httpRequester);
  return {
    clock,
    monotonicClock: new GlobalMonotonicClock(),
    httpRequester,
    slackNotifier,
    alertChannels: (name, config) => createAlertChannel(name, config, { slackNotifier }),
    stateStore: new D1MonitorStateStore(database, validatorSource, clock),
    reportStore: new R2RunReportStore(buckets.reportBucket),
    createRunHistoryStore: () =>
      new R2RunHistoryStore(
        requireBinding(buckets.historyBucket, runnerEnvironmentVariables.historyBucket),
        '',
      ),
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
 * Runs the bundle's due checks once over one invocation's `env`.
 *
 * @param data - the bundle's data module.
 * @param env - the Worker's bindings and variables.
 * @param httpRequester - makes every request.
 * @returns the run's totals.
 * @throws Error naming the binding or variable, never a value, when the D1 or R2 binding is missing or
 *   `STAINLEX_MONITOR_REPORT_BUCKET_NAME` is not a bucket name; nothing has run then.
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
      history: buckets.historyBucket === undefined ? null : workersHistoryLocation,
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
 * Worker's logs, holding only `Monitor/RunLeaseHeld` or the failed run's error name, never a message or a value.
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
