import { availableParallelism } from 'node:os';

import { ConfigFixPatchService, type IConfigModule, KeyPathService } from '@stainlex/config';
import { createConformanceModule, defaultConformanceDirectories } from '@stainlex/conformance';
import { YamlEditService } from '@stainlex/source-positions';
import { createWriterKitModule } from '@stainlex/writer-kit';

import { createSetupMethods } from './init.wiring.js';
import { createBuildPipeline, createConformanceBuildServices } from './build-pipeline.wiring.js';
import { createTargetModules } from './target-build.wiring.js';
import { createNodeFileWatcher } from './file-watcher.wiring.js';
import { createDiffAndPreviewMethods } from './preview.wiring.js';
import { createDocsServeMethod } from './docs-serve.wiring.js';
import { createReleaseStatusMethod } from './release.wiring.js';
import { checkCommandTimeoutMs } from './constants/check-command-timeout.constant.js';
import { watchDebounceMs } from './constants/watch-debounce.constant.js';
import type { IBuildOutcome } from './interfaces/i-build-outcome.js';
import type { IBuildRequest } from './interfaces/i-build-request.js';
import type { IConformanceReport } from './interfaces/i-conformance-report.js';
import type { IConformanceRunnerParts } from './interfaces/i-conformance-runner-parts.js';
import type { IConformanceWiring } from './interfaces/i-conformance-wiring.js';
import type { ICoreOptions } from './interfaces/i-core-options.js';
import type { IGeneratorMethods } from './interfaces/i-generator-methods.js';
import type { IGeneratorWiring } from './interfaces/i-generator-wiring.js';
import type { ILintWithInputs } from './interfaces/i-lint-with-inputs.js';
import type { IPipelineParts } from './interfaces/i-pipeline-parts.js';
import type { IStainlexCore } from './interfaces/i-stainlex-core.js';
import type { BuildService } from './services/build.service.js';
import { ChildProcessDriverRunner } from './services/child-process.driver-runner.js';
import type { ChildProcessService } from './services/child-process.service.js';
import { ConformanceRunnerService } from './services/conformance-runner.service.js';
import { EnvService } from './services/env.service.js';
import { LintFixService } from './services/lint-fix.service.js';
import { LintWatchService } from './services/lint-watch.service.js';
import { ToolchainService } from './services/toolchain.service.js';
import { MissingTargetWriterException } from './exceptions/missing-target-writer.exception.js';

/**
 * Wires the generator half of the core: the target writers, the build pipelines and every method that runs one.
 *
 * @param options - the front end's bindings.
 * @param wiring - the parts the composition root made, which this half shares with the rest of the core.
 * @returns the generator's methods.
 * @remarks
 * `createStainlexCore` imports this module on the first call that needs it, so a command that builds nothing loads no
 * target package, no TypeScript compiler, no Prettier and no Ruff. Import it statically from nowhere else in the core.
 */
export function createGeneratorMethods(
  options: ICoreOptions,
  { sharedParts, sdkModelModule, yamlSourceService }: IGeneratorWiring,
): IGeneratorMethods {
  const { configModule, childProcessService, modelNamingService } = sharedParts;
  const { writers, shippedWriters, drivers, snippetSources } =
    createTargetModules(modelNamingService);
  const pipelineParts: IPipelineParts = {
    ...sharedParts,
    writerKitModule: createWriterKitModule(writers, options.random),
    snippetSources,
  };
  const buildPipeline = createBuildPipeline(pipelineParts, shippedWriters);
  const { buildService, checkCommandRunnerService } = buildPipeline;
  return {
    inspectModel: (request) => buildService.inspectModel(request),
    ...createSetupMethods(options, pipelineParts, buildPipeline, [
      sdkModelModule,
      yamlSourceService,
      { writers, checkCommandRunnerService },
      shippedWriters,
    ]),
    ...createBuildMethods(buildService, childProcessService),
    ...createWatchMethods(buildService, configModule),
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
 * Binds `lint --fix` and `lint --watch`, with `IFileWatcher` bound to
 * `NodeFileWatcher` over Node's `fs.watch` and `fs.statSync`.
 *
 * @param buildService - runs each `lint` the watch starts.
 * @param configModule - discovery, which lists the files to watch.
 * @returns the three pipeline methods.
 */
function createWatchMethods(
  buildService: BuildService,
  configModule: IConfigModule,
): Pick<IStainlexCore, 'fixLint' | 'watchLint' | 'watchFixLint'> {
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
