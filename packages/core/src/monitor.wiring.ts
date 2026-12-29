import { resolve } from 'node:path';

import { FailOnThreshold } from '@stainlex/diagnostics';
import {
  AjvCompilingValidatorSource,
  createAlertChannel,
  createMonitorModule,
  DenoScriptSandbox,
  GlobalMonotonicClock,
  GlobalTimer,
  FileRunReportStore,
  type IMonitorApiModel,
  type IMonitorBuildSource,
  type IMonitorModuleParts,
  NodeMonitorFileSource,
  JsonFileMonitorStateStore,
  WebhookSlackNotifier,
} from '@stainlex/monitor';
import {
  GcpMetadataTokenProvider,
  GcsMonitorStateStore,
  GcsRunReportStore,
  type IRunHistoryStoreSources,
  JsonApiGcsObjectClient,
  LazyAwsSdkS3ObjectClient,
  NodemailerMailTransport,
  RoutingMonitorStateStore,
  RoutingRunHistoryStore,
  RoutingRunReportStore,
  S3RunReportStore,
} from '@stainlex/monitor-runners';
import { specPointerService } from '@stainlex/openapi';
import type { YamlSourceService } from '@stainlex/source-positions';

import type { IBuildRequest } from './interfaces/i-build-request.js';
import type { ICoreOptions } from './interfaces/i-core-options.js';
import type { IModelInspector } from './interfaces/i-model-inspector.js';
import type { ICommonParts } from './interfaces/i-common-parts.js';
import type { IStainlexCore } from './interfaces/i-stainlex-core.js';
import { EnvService } from './services/env.service.js';
import { ToolchainService } from './services/toolchain.service.js';

/**
 * Binds `monitor` (F48, design §3.3): the monitor module over its ports, the shared services and an SDK-model loader
 * that wraps the one build service.
 *
 * @param pipelineParts - the shared clock, HTTP requester, child-process service, diagnostics module and generator version.
 * @param buildService - builds the SDK model the monitor's `call` steps, `matchesSchema` and `generate` read.
 * @param yamlSourceService - parses the check and environments files with source positions.
 * @param options - the front end's clock and the spec-only `monitorPartOverrides`.
 * @returns the pipeline field.
 * @remarks
 * Each port is bound to its adapter; the state store routes a `gs://` path to Cloud Storage and any other path to disk (M16 design §8), and the report and history stores an `s3://` path to S3, a `gs://` path to Cloud Storage and any other path to disk (M17 appendix §C.1); the S3 client reads the AWS credentials and region of the environment, and the S3-compatible endpoint when one is set, when a call first needs them. `monitorPartOverrides` is spread over the bound parts, so a spec's part wins; the Slack notifier
 * and the Runscope API client are built over the effective `httpRequester`, so an overriding requester reaches them; `alertChannels` builds each channel over the
 * final parts, so an overriding Slack notifier reaches it.
 */
export function createMonitorMethods(
  pipelineParts: ICommonParts,
  buildService: IModelInspector,
  yamlSourceService: YamlSourceService,
  options: ICoreOptions,
): Pick<IStainlexCore, 'monitor'> {
  const overrides = options.monitorPartOverrides ?? {};
  const monotonicClock = new GlobalMonotonicClock();
  const httpRequester = overrides.httpRequester ?? pipelineParts.httpRequester;
  const validatorSource = new AjvCompilingValidatorSource();
  const gcsClient = new JsonApiGcsObjectClient(
    httpRequester,
    new GcpMetadataTokenProvider(httpRequester, pipelineParts.clock),
  );
  const envService = new EnvService();
  const historySources: IRunHistoryStoreSources = {
    gcsClient,
    startDirectory: options.startDirectory,
    s3Client: new LazyAwsSdkS3ObjectClient({
      read: () => envService.resolveMonitorS3Variables(),
    }),
  };
  const parts: IMonitorModuleParts = {
    clock: pipelineParts.clock,
    monotonicClock,
    httpRequester,
    slackNotifier: new WebhookSlackNotifier(httpRequester),
    alertChannels: (name, config) => createAlertChannel(name, config, parts),
    createMailTransport: (smtpUrlEnvName) =>
      new NodemailerMailTransport(smtpUrlEnvName, (variableName) =>
        envService.resolveSmtpUrl(variableName),
      ),
    stateStore: new RoutingMonitorStateStore(
      new GcsMonitorStateStore(gcsClient, validatorSource),
      new JsonFileMonitorStateStore(validatorSource, options.startDirectory),
    ),
    createRunHistoryStore: (history) => new RoutingRunHistoryStore(history, historySources),
    reportStore: new RoutingRunReportStore(
      new GcsRunReportStore(gcsClient),
      new S3RunReportStore(historySources.s3Client),
      new FileRunReportStore(options.startDirectory),
    ),
    ...createScriptParts(pipelineParts, envService),
    fileSource: new NodeMonitorFileSource(options.startDirectory),
    timer: new GlobalTimer(),
    yamlSourceService,
    specPointerService,
    diagnosticsModule: pipelineParts.diagnosticsModule,
    generatorVersion: pipelineParts.generatorVersion,
    startDirectory: options.startDirectory,
    loadApiModel: { load: (source) => loadApiModel(buildService, source) },
    validatorSource,
    ...overrides,
  };
  return { monitor: createMonitorModule(parts) };
}

/**
 * Binds the script ports (F48): the process runner, the Deno setup environment and the Deno sandbox.
 *
 * @param pipelineParts - holds the shared child-process service.
 * @param envService - resolves the cache, Deno directory, release URL and npm registry.
 * @returns the script parts of the monitor module.
 */
function createScriptParts(
  pipelineParts: ICommonParts,
  envService: EnvService,
): Pick<IMonitorModuleParts, 'processRunner' | 'denoSetupEnvironment' | 'scriptSandbox'> {
  return {
    processRunner: pipelineParts.childProcessService,
    denoSetupEnvironment: {
      cacheDirectory: envService.resolveCacheDirectory(),
      denoDirectory: resolve(envService.resolveDenoDirectory()),
      releaseUrl: envService.resolveDenoReleaseUrl(),
      npmRegistry: envService.resolveNpmRegistry(),
    },
    scriptSandbox: new DenoScriptSandbox(
      pipelineParts.childProcessService,
      new ToolchainService(new EnvService()),
      new EnvService().resolveDenoDirectory(),
    ),
  };
}

/**
 * Builds the SDK model for the monitor, writing nothing: `BuildService.inspectModel` with the source's inputs.
 *
 * @param buildService - runs the stages up to the SDK model.
 * @param source - where to start, and the `--config` and `--spec` overrides.
 * @returns the model and the loaded spec, or `null` when the run stopped before either (`Monitor/ApiModelUnavailable`).
 */
export async function loadApiModel(
  buildService: IModelInspector,
  source: IMonitorBuildSource,
): Promise<IMonitorApiModel | null> {
  const { loaded, model } = await buildService.inspectModel(toBuildRequest(source));
  const spec = loaded?.spec ?? null;
  if (model === null || spec === null) {
    return null;
  }
  return { model, spec };
}

/**
 * Maps the monitor's build source to the pipeline's request; `postman generate` reads its model through it too.
 *
 * @param source - the monitor-owned inputs, which name no core type (core depends on the monitor).
 * @returns the request: `--fail-on never`, because the monitor reports the model as available or not and never fails
 *   on its findings, and every build-only flag off.
 */
export function toBuildRequest(source: IMonitorBuildSource): IBuildRequest {
  return {
    startDirectory: source.startDirectory,
    configOverride: source.configOverride,
    specOverrides: source.specOverrides,
    isVerbose: source.isVerbose,
    allowRemoteRefs: source.allowRemoteRefs,
    failOn: FailOnThreshold.never,
    isTestStepSkipped: false,
    isIntegrating: false,
    isPushing: false,
    isResuming: false,
  };
}
