import { join, resolve } from 'node:path';

import {
  BundledApiModelLoader,
  DenoScriptSandbox,
  GlobalClock,
  GlobalMonotonicClock,
  GlobalRandom,
  GlobalTimer,
  InMemoryMonitorFileSource,
  NoRunLease,
  PrecompiledValidatorSource,
  RefusingScriptSandbox,
  WebhookSlackNotifier,
  bundledCheckDirectory,
  createAlertChannel,
  defaultMonitorConcurrency,
  runMonitorOnce,
  runnerLabels,
  serverlessHostTimeLimitMs,
  summariseRunOnce,
  type IApiModelLoader,
  type IMonitorDataModule,
  type IMonitorRunOnceRequest,
  type IMonitorRunnerParts,
  type IRunOnceSummary,
  type IScriptSandbox,
} from '@stainlex/monitor';
import { specPointerService } from '@stainlex/openapi';
import { YamlSourceService } from '@stainlex/source-positions';

import { ajvRuntimeHelpers } from '../constants/ajv-runtime-helpers.constant.js';
import { bundledBuildSource } from '../constants/bundled-runner.constant.js';
import { lambdaLayerMount } from '../constants/lambda-runner.constant.js';
import type { ILambdaRunnerAdapters } from '../interfaces/i-lambda-runner-adapters.js';
import type { ILambdaRunnerConfig } from '../interfaces/i-lambda-runner-config.js';
import type { IRunnerEnvironment } from '../ports/runner-environment.port.js';
import { EnvToolchain } from './env.toolchain.js';
import { readMonitorLocation } from './location.function.js';
import { readLambdaRunnerConfig } from './lambda-runner-config.function.js';
import { S3MonitorStateStore } from './s3.monitor-state-store.js';
import { S3RunHistoryStore } from './s3.run-history-store.js';
import { S3RunReportStore } from './s3.run-report-store.js';
import { parseS3HistoryLocation } from './run-history-location.function.js';

/**
 * Builds the script sandbox: Deno from the layer when the bundle has scripts, else the refusing sandbox.
 *
 * @param config - the checked configuration, whose `denoPath` is set exactly when the bundle has scripts.
 * @param adapters - gives the process runner Deno starts through.
 * @returns the sandbox. Deno runs from the read-only layer, its `DENO_DIR` and the shim beside it, with no copy to
 *   `/tmp` (spike 1001).
 */
function createScriptSandbox(
  config: ILambdaRunnerConfig,
  adapters: ILambdaRunnerAdapters,
): IScriptSandbox {
  if (config.denoPath === null) {
    return new RefusingScriptSandbox();
  }
  const layerMount = resolve(config.denoPath, lambdaLayerMount.fromDenoBinary);
  return new DenoScriptSandbox(
    adapters.processRunner,
    new EnvToolchain(config.denoPath),
    join(layerMount, lambdaLayerMount.denoDirectory),
    join(layerMount, lambdaLayerMount.shim),
  );
}

/**
 * Builds the run path's parts over the bundle and the adapters (F48, M16 appendix §A.4).
 *
 * @param data - the bundle's data module.
 * @param config - the checked configuration.
 * @param adapters - the S3, HTTP and process clients.
 * @returns the parts, with the history kept in S3 and `NoRunLease`: on Lambda the guards are reserved concurrency 1, no retries and the due selection.
 */
function createLambdaRunnerParts(
  data: IMonitorDataModule,
  config: ILambdaRunnerConfig,
  adapters: ILambdaRunnerAdapters,
): IMonitorRunnerParts {
  const validatorSource = new PrecompiledValidatorSource(
    data.createPrecompiledValidators(ajvRuntimeHelpers),
  );
  const noApiModelLoader: IApiModelLoader = { load: () => Promise.resolve(null) };
  const clock = new GlobalClock();
  const slackNotifier = new WebhookSlackNotifier(adapters.httpRequester);
  return {
    clock,
    monotonicClock: new GlobalMonotonicClock(),
    httpRequester: adapters.httpRequester,
    slackNotifier,
    alertChannels: (name, config) =>
      createAlertChannel(name, config, {
        slackNotifier,
        httpRequester: adapters.httpRequester,
        clock,
        createMailTransport: adapters.createMailTransport,
      }),
    stateStore: new S3MonitorStateStore(adapters.s3Client, validatorSource),
    reportStore: new S3RunReportStore(adapters.s3Client),
    createRunHistoryStore: (history) =>
      new S3RunHistoryStore(adapters.s3Client, parseS3HistoryLocation(history)),
    scriptSandbox: createScriptSandbox(config, adapters),
    fileSource: new InMemoryMonitorFileSource(data.files),
    timer: new GlobalTimer(),
    yamlSourceService: new YamlSourceService(),
    specPointerService,
    generatorVersion: data.cliVersion,
    loadApiModel:
      data.apiModel === null ? noApiModelLoader : new BundledApiModelLoader(data.apiModel),
    validatorSource,
    runLease: new NoRunLease(),
    random: new GlobalRandom(),
  };
}

/**
 * Builds the Lambda handler, once per cold start (F48, M16 appendix §A.4): the parts, the configuration and the
 * request are made here, so an invocation only runs the due checks.
 *
 * @param data - the bundle's `monitor-data.mjs`.
 * @param environment - the function's variables.
 * @param adapters - the S3, HTTP and process clients.
 * @returns the handler: one call runs the bundle's due checks once, posts to Slack, writes the state and the report,
 *   and answers the totals.
 * @throws Error at cold start, naming the variable and never its value, when the configuration is not usable.
 */
export function createLambdaHandler(
  data: IMonitorDataModule,
  environment: IRunnerEnvironment,
  adapters: ILambdaRunnerAdapters,
): () => Promise<IRunOnceSummary> {
  const variables = environment.read();
  const config = readLambdaRunnerConfig(variables, data.hasScripts);
  const parts = createLambdaRunnerParts(data, config, adapters);
  const request: IMonitorRunOnceRequest = {
    checkDirectory: bundledCheckDirectory,
    statePath: config.statePath,
    reportDirectory: config.reportDirectory,
    environment: variables,
    environmentName: config.environmentName,
    location: readMonitorLocation(variables),
    history: config.history,
    dashboard: config.dashboard,
    includesDashboardExcerpts: config.includesDashboardExcerpts,
    concurrency: defaultMonitorConcurrency,
    hostTimeLimitMs: serverlessHostTimeLimitMs,
    runnerLabel: runnerLabels.awsLambda,
    label: null,
    buildSource: bundledBuildSource,
  };
  return async () =>
    summariseRunOnce(await runMonitorOnce(request, parts, new AbortController().signal));
}
