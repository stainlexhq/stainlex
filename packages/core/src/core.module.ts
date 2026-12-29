import { availableParallelism } from 'node:os';

import {
  ConfigFixPatchService,
  createConfigModule,
  type IConfigModule,
  KeyPathService,
} from '@stainlex/config';
import { createConformanceModule, defaultConformanceDirectories } from '@stainlex/conformance';
import { createDiagnosticsModule, type IDiagnosticsModule } from '@stainlex/diagnostics';
import { GlobalMonotonicClock, NodeHttpRequester } from '@stainlex/monitor';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule } from '@stainlex/sdk-model';
import {
  createSourcePositionsModule,
  type YamlSourceService,
  YamlEditService,
} from '@stainlex/source-positions';
import { createWriterKitModule } from '@stainlex/writer-kit';

import { createSetupMethods } from './init.wiring.js';
import { createBuildPipeline, createConformanceBuildServices } from './build-pipeline.wiring.js';
import { createTargetModules } from './target-build.wiring.js';
import { createNodeFileWatcher } from './file-watcher.wiring.js';
import { createDiffAndPreviewMethods } from './preview.wiring.js';
import { createDocsServeMethod } from './docs-serve.wiring.js';
import { createReleaseStatusMethod } from './release.wiring.js';
import { createMonitorMethods } from './monitor.wiring.js';
import { createPostmanMethods } from './postman.wiring.js';
import { createStatusMethods } from './status.wiring.js';
import { checkCommandTimeoutMs } from './constants/check-command-timeout.constant.js';
import { stainlexVersion } from './constants/stainlex-version.constant.js';
import { childProcessKillGraceMs } from './constants/child-process-kill-grace.constant.js';
import { watchDebounceMs } from './constants/watch-debounce.constant.js';
import type { IBuildOutcome } from './interfaces/i-build-outcome.js';
import type { IBuildRequest } from './interfaces/i-build-request.js';
import type { IConformanceReport } from './interfaces/i-conformance-report.js';
import type { IConformanceRunnerParts } from './interfaces/i-conformance-runner-parts.js';
import type { IConformanceWiring } from './interfaces/i-conformance-wiring.js';
import type { ICoreOptions } from './interfaces/i-core-options.js';
import type { ILintWithInputs } from './interfaces/i-lint-with-inputs.js';
import type { IPipelineParts } from './interfaces/i-pipeline-parts.js';
import type { IStainlexCore } from './interfaces/i-stainlex-core.js';
import type { BuildService } from './services/build.service.js';
import { ChildProcessDriverRunner } from './services/child-process.driver-runner.js';
import { silentCheckEnvironmentListener } from './constants/python-check-environment.constant.js';
import { ChildProcessService } from './services/child-process.service.js';
import { ConformanceRunnerService } from './services/conformance-runner.service.js';
import { EnvService } from './services/env.service.js';
import { LintFixService } from './services/lint-fix.service.js';
import { LintWatchService } from './services/lint-watch.service.js';
import { ToolchainService } from './services/toolchain.service.js';
import { WorkspaceRelativePathService } from './services/workspace-relative-path.service.js';
import { WorkspaceService } from './services/workspace.service.js';
import { MissingTargetWriterException } from './exceptions/missing-target-writer.exception.js';

/**
 * The composition root: joins every package's module and binds each port to its adapter
 * (architecture v2).
 *
 * @param options - the clock and randomness the front end binds.
 * @returns the pipeline every front end calls.
 * @remarks
 * - Every child process (the check commands, Prism, and each conformance driver and its compile)
 *   goes through one `ChildProcessService`, which `IProcessLauncher` and `IProcessRunner` are bound to (G47-I6), and
 *   `IDriverRunner` through `ChildProcessDriverRunner` (no third spawn path). `stop` tree-kills the test command and the mock
 *   server together; the check's `finally` stop then finds the mock server already exited. `kill`
 *   reaches every tree at once, a Prism still starting too.
 * - `ITargetWriter` is bound to the registered writers: TypeScript (shipped), and the Python
 *   and Go walking skeletons (M4 tasks 325 and 326, preview) with their conformance drivers, and
 *   the docs site and the OpenAPI document (M20 tasks 1546 and 1556, shipped by 1568, no conformance driver).
 *   `build`, `lint` and `watch` run a pipeline over the shipped writers only; `conformance` runs
 *   one over its target's writer (ON-22); `IMockServer` to Prism; `IRemoteDocumentFetcher` to `NodeRemoteDocumentFetcher` with Node's default roots, which
 *   the spec loader calls only under `--allow-remote-refs` (D35); `IFileWatcher` to
 *   `NodeFileWatcher`, which only `lint --watch` starts; `IClock` and `IRandom` to
 *   `options`. Nothing in M0 reads the clock yet; it is bound here so the first stage that needs
 *   time takes it from the port rather than from `Date`.
 * - There is no dependency-injection framework. Each module is created once, so a stateless service
 *   is shared by every stage that needs it.
 */
export function createStainlexCore(options: ICoreOptions): IStainlexCore {
  const { yamlSourceService } = createSourcePositionsModule();
  const configModule = createConfigModule(yamlSourceService);
  const openapiModule = createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null));
  const sdkModelModule = createSdkModelModule(openapiModule, configModule);
  const { sdkModelBuilderService, modelNamingService } = sdkModelModule;
  const { writers, shippedWriters, drivers, snippetSources } =
    createTargetModules(modelNamingService);
  const childProcessService = new ChildProcessService(new EnvService(), childProcessKillGraceMs);
  const pipelineParts: IPipelineParts = {
    configModule,
    openapiModule,
    diagnosticsModule: createDiagnosticsModule(),
    sdkModelBuilderService,
    writerKitModule: createWriterKitModule(writers, options.random),
    childProcessService,
    workspaceRelativePathService: new WorkspaceRelativePathService(),
    generatorVersion: stainlexVersion,
    clock: options.clock,
    modelNamingService,
    httpRequester: new NodeHttpRequester(new GlobalMonotonicClock()),
    checkEnvironmentListener: options.checkEnvironmentListener ?? silentCheckEnvironmentListener,
    snippetSources,
  };
  const buildPipeline = createBuildPipeline(pipelineParts, shippedWriters);
  const { buildService, checkCommandRunnerService } = buildPipeline;
  return {
    version: stainlexVersion,
    configSchema: configModule.stainlexConfigSchema,
    ...createSetupMethods(options, pipelineParts, buildPipeline, [
      sdkModelModule,
      yamlSourceService,
      { writers, checkCommandRunnerService },
      shippedWriters,
    ]),
    ...createBuildMethods(buildService, childProcessService),
    ...createWorkspaceAndWatchMethods(
      buildService,
      configModule,
      pipelineParts.diagnosticsModule,
      pipelineParts.workspaceRelativePathService,
    ),
    ...createConformanceMethod({
      ...buildPipeline,
      buildServicesByTarget: createConformanceBuildServices(pipelineParts, writers),
      childProcessService,
      yamlSourceService,
      toolchain: new ToolchainService(new EnvService()),
      drivers,
      directories: options.conformanceDirectories ?? defaultConformanceDirectories,
    }),
    ...createDiffAndPreviewMethods(pipelineParts, buildPipeline, writers),
    ...createDocsServeMethod(pipelineParts, shippedWriters),
    ...createReleaseStatusMethod(pipelineParts, buildService, yamlSourceService, options.clock),
    ...createExternalServiceMethods(pipelineParts, buildService, yamlSourceService, options),
    ...createStatusMethods(options, yamlSourceService, pipelineParts.httpRequester),
    ...createProcessControls(childProcessService),
  };
}

/**
 * Binds `runConformance`: the conformance package's loader and scenario runner, with
 * `IDriverRunner` bound to `ChildProcessDriverRunner` over the one child-process service (no third
 * spawn path), so `stop` and `kill` reach every driver and every driver compile (unconfirmed name).
 *
 * @param wiring - the shared build, check-runner, child-process and YAML services, and the drivers.
 * @returns the pipeline method.
 * @remarks
 * Nothing here reads the scenario or fixture directories: the loader reads them when a run starts.
 * They are `wiring.directories`, the package's own unless the front end gave others (F20 acceptance 5).
 * The scenarios run at most `resolveConformanceConcurrency(availableParallelism())` at once.
 */
function createConformanceMethod(
  wiring: IConformanceWiring,
): Pick<IStainlexCore, 'runConformance'> {
  const { buildServicesByTarget, checkCommandRunnerService, childProcessService, directories } =
    wiring;
  const { scenarioLoaderService, scenarioRunService } = createConformanceModule(
    wiring.yamlSourceService,
    new ChildProcessDriverRunner(childProcessService),
  );
  const variantsByTarget = new Map(
    wiring.drivers.map((driver) => [
      driver.target,
      {
        buildVariants: driver.buildVariants.map(({ name }) => name),
        runVariants: driver.runVariants,
      },
    ]),
  );
  const runnerParts: Omit<IConformanceRunnerParts, 'buildWithModel'> = {
    loadScenarios: () =>
      scenarioLoaderService.loadAll(
        directories.scenariosDirectory,
        directories.fixturesDirectory,
        variantsByTarget,
      ),
    runScenario: (loaded, context) => scenarioRunService.run(loaded, context),
    runChildProcess: (request) => childProcessService.run(request),
    resolveInstalledPath: (target, specifier) =>
      checkCommandRunnerService.resolveInstalledPath(target, specifier),
    toolchain: wiring.toolchain,
    drivers: wiring.drivers,
    fixturesDirectory: directories.fixturesDirectory,
    builtFixturesDirectory: directories.builtFixturesDirectory,
    cpuCount: availableParallelism(),
    compileTimeoutMs: checkCommandTimeoutMs,
    prepareCachedEnvironment: (request) =>
      wiring.pythonCheckEnvironmentService.prepareConformance(request),
    resolveProcessEnvironment: () => new EnvService().resolveProcessEnvironment(),
  };
  return {
    runConformance: (request): Promise<IConformanceReport> => {
      // A target with no writer has no pipeline; the runner refuses it for its missing driver first.
      const driver = wiring.drivers.find(({ target }) => target === request.target);
      const buildService = buildServicesByTarget.get(driver?.buildTarget ?? request.target);
      const buildWithModel: IConformanceRunnerParts['buildWithModel'] = (buildRequest) =>
        buildService?.buildWithModel(buildRequest) ??
        Promise.reject(new MissingTargetWriterException(request.target));
      return new ConformanceRunnerService({ ...runnerParts, buildWithModel }).run(request);
    },
  };
}

/**
 * Binds `build`, `lint` and `transformSpec` to the one build service.
 *
 * @param buildService - runs the pipeline for every command that reads a spec and a config.
 * @param childProcessService - keeps every child of a `build --offline` off the network.
 * @returns the three pipeline methods.
 */
function createBuildMethods(
  buildService: BuildService,
  childProcessService: ChildProcessService,
): Pick<IStainlexCore, 'build' | 'lint' | 'transformSpec'> {
  return {
    build: (request) =>
      request.isOffline === true
        ? childProcessService.runOffline(() => buildService.build(request))
        : buildService.build(request),
    lint: (request) => buildService.lint(request),
    transformSpec: (request) => buildService.transformSpec(request),
  };
}

/**
 * Binds `stop` and `kill` to the one child-process service, which runs every check command and
 * launches every mock server.
 *
 * @param childProcessService - runs and launches every child process.
 * @returns `stop`, which ends the running check, and `kill`, which ends every process now.
 */
function createProcessControls(
  childProcessService: ChildProcessService,
): Pick<IStainlexCore, 'stop' | 'kill'> {
  return {
    stop: () => childProcessService.stopAll(),
    kill: (): void => {
      childProcessService.killAllNow();
    },
  };
}

/**
 * Binds `workspace init`, `workspace status`, `lint --fix` and `lint --watch`, with `IFileWatcher` bound to
 * `NodeFileWatcher` over Node's `fs.watch` and `fs.statSync`.
 *
 * @param buildService - runs each `lint` the watch starts.
 * @param configModule - discovery and the workspace file writer.
 * @param diagnosticsModule - the collector factory discovery needs.
 * @param workspaceRelativePathService - makes the workspace's and the failures' paths relative.
 * @returns the five pipeline methods.
 */
function createWorkspaceAndWatchMethods(
  buildService: BuildService,
  configModule: IConfigModule,
  diagnosticsModule: IDiagnosticsModule,
  workspaceRelativePathService: WorkspaceRelativePathService,
): Pick<
  IStainlexCore,
  'initWorkspace' | 'describeWorkspace' | 'fixLint' | 'watchLint' | 'watchFixLint'
> {
  const workspaceService = new WorkspaceService(
    configModule,
    diagnosticsModule,
    workspaceRelativePathService,
  );
  const lintCollectingInputs = (request: IBuildRequest): Promise<ILintWithInputs> =>
    buildService.lintCollectingInputs(request);
  const configFixPatchService = new ConfigFixPatchService(
    new KeyPathService(),
    new YamlEditService(),
  );
  const createLintFixService = (): LintFixService =>
    new LintFixService({ lint: lintCollectingInputs, configFixPatchService });
  const createLintWatchService = (
    lint: (request: IBuildRequest) => Promise<ILintWithInputs>,
  ): LintWatchService<IBuildOutcome> =>
    new LintWatchService({
      lint,
      listCandidatePaths: (request: IBuildRequest): string[] =>
        configModule.workspaceDiscoveryService.listCandidatePaths(request),
      fileWatcher: createNodeFileWatcher(),
      debounceMs: watchDebounceMs,
    });
  return {
    initWorkspace: (request) => workspaceService.initWorkspace(request),
    describeWorkspace: (request) => workspaceService.describeWorkspace(request),
    fixLint: async (request) => (await createLintFixService().lintAndFix(request)).outcome,
    watchLint: (request, onOutcome, onFault, signal) =>
      createLintWatchService(lintCollectingInputs).watch(request, onOutcome, onFault, signal),
    watchFixLint: (request, onOutcome, onFault, signal): Promise<void> => {
      const lintFixService = createLintFixService();
      return createLintWatchService((lintRequest) => lintFixService.lintAndFix(lintRequest)).watch(
        request,
        onOutcome,
        onFault,
        signal,
      );
    },
  };
}

/**
 * Binds the commands that talk to other services over the one shared HTTP requester: `monitor` and `postman`.
 *
 * @param pipelineParts - the shared pipeline parts, holding the requester.
 * @param buildService - builds the SDK model both read.
 * @param yamlSourceService - parses the monitor's check and environments files with source positions.
 * @param options - the front end's clock and the spec-only part overrides.
 * @returns the `monitor` and `postman` pipeline fields.
 */
function createExternalServiceMethods(
  pipelineParts: IPipelineParts,
  buildService: BuildService,
  yamlSourceService: YamlSourceService,
  options: ICoreOptions,
): Pick<IStainlexCore, 'monitor' | 'postman'> {
  return {
    ...createMonitorMethods(pipelineParts, buildService, yamlSourceService, options),
    ...createPostmanMethods(pipelineParts, buildService, options),
  };
}
