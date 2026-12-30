import { createConfigModule, type IConfigModule } from '@stainlex/config';
import { createDiagnosticsModule } from '@stainlex/diagnostics';
import { GlobalMonotonicClock, NodeHttpRequester } from '@stainlex/monitor';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule } from '@stainlex/sdk-model';
import { createSourcePositionsModule, type YamlSourceService } from '@stainlex/source-positions';

import { createModelInspector } from './model-inspector.wiring.js';
import { createMonitorMethods } from './monitor.wiring.js';
import { createPostmanMethods } from './postman.wiring.js';
import { stainlexVersion } from './constants/stainlex-version.constant.js';
import { childProcessKillGraceMs } from './constants/child-process-kill-grace.constant.js';
import { silentCheckEnvironmentListener } from './constants/python-check-environment.constant.js';
import { resolvePythonRuntimeLeg } from './constants/python-runtime-leg.constant.js';
import type { ICommonParts } from './interfaces/i-common-parts.js';
import type { ICoreOptions } from './interfaces/i-core-options.js';
import type { IGeneratorMethods } from './interfaces/i-generator-methods.js';
import type { IGeneratorWiring } from './interfaces/i-generator-wiring.js';
import type { IStainlexCore } from './interfaces/i-stainlex-core.js';
import { ChildProcessService } from './services/child-process.service.js';
import { describeConfigKey } from './services/describe-config-key.function.js';
import { EnvService } from './services/env.service.js';
import { WorkspaceRelativePathService } from './services/workspace-relative-path.service.js';
import { WorkspaceService } from './services/workspace.service.js';

/**
 * The composition root: joins every package's module and binds each port to its adapter
 * (architecture v2).
 *
 * @param options - the clock and randomness the front end binds.
 * @returns the pipeline every front end calls.
 * @remarks
 * - A command has made only what it uses. The generator half (`generator.wiring.ts`) is imported by the first call that
 *   needs it; the config, spec, monitor and Postman modules, which compile their schemas as they are made, wait for the
 *   first read. Each is made once per core. The child-process service is made at once, so `stop` and `kill` reach the
 *   generator's processes too, even while it loads.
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
  const envService = new EnvService();
  // The generator reads the leg when it loads; it is checked here so a wrong value fails every command at once.
  resolvePythonRuntimeLeg(envService.resolveProcessEnvironment());
  const { yamlSourceService } = createSourcePositionsModule();
  const childProcessService = new ChildProcessService(envService, childProcessKillGraceMs);
  const commonParts = createCommonParts(options, childProcessService);
  const configModule = once(() => createConfigModule(yamlSourceService));
  const generatorWiring = once(() =>
    createGeneratorWiring(commonParts, configModule(), yamlSourceService),
  );
  const { inspectModel, ...generatorCommands } = createLoadingGeneratorMethods(
    options,
    generatorWiring,
  );
  const modelInspector = once(() => createModelInspector(generatorWiring().sharedParts));
  const monitorMethods = once(() =>
    createMonitorMethods(
      commonParts,
      { inspectModel: (request) => modelInspector().inspectModel(request) },
      yamlSourceService,
      options,
    ),
  );
  const postmanMethods = once(() =>
    createPostmanMethods(generatorWiring().sharedParts, { inspectModel }, options),
  );
  const workspaceService = once(
    () =>
      new WorkspaceService(
        configModule(),
        commonParts.diagnosticsModule,
        commonParts.workspaceRelativePathService,
      ),
  );
  return {
    version: stainlexVersion,
    get configSchema(): IStainlexCore['configSchema'] {
      return configModule().stainlexConfigSchema;
    },
    get monitor(): IStainlexCore['monitor'] {
      return monitorMethods().monitor;
    },
    get postman(): IStainlexCore['postman'] {
      return postmanMethods().postman;
    },
    ...generatorCommands,
    initWorkspace: (request) => workspaceService().initWorkspace(request),
    describeWorkspace: (request) => workspaceService().describeWorkspace(request),
    describeConfigKey: (keyPath) => describeConfigKey(configModule(), keyPath),
    loadStatus: once(async () => {
      const { createStatusCore } = await import('./status.wiring.js');
      return createStatusCore(options, yamlSourceService, commonParts.httpRequester);
    }),
    ...createProcessControls(childProcessService),
  };
}

/**
 * Makes the parts every command has.
 *
 * @param options - the front end's clock and listener.
 * @param childProcessService - the core's one, which `stop` and `kill` end.
 * @returns the parts; none compiles a schema or loads a target.
 */
function createCommonParts(
  options: ICoreOptions,
  childProcessService: ChildProcessService,
): ICommonParts {
  return {
    diagnosticsModule: createDiagnosticsModule(),
    childProcessService,
    workspaceRelativePathService: new WorkspaceRelativePathService(),
    generatorVersion: stainlexVersion,
    clock: options.clock,
    httpRequester: new NodeHttpRequester(new GlobalMonotonicClock()),
    checkEnvironmentListener: options.checkEnvironmentListener ?? silentCheckEnvironmentListener,
  };
}

/**
 * Defers making a part until it is first asked for.
 *
 * @param create - makes the part.
 * @returns the part, made by the first call and the same one ever after.
 */
function once<TPart>(create: () => TPart): () => TPart {
  let made: { readonly part: TPart } | undefined;
  return () => (made ??= { part: create() }).part;
}

/**
 * Makes the source modules and what the generator shares with the rest of the core.
 *
 * @param commonParts - the parts every command has.
 * @param configModule - the core's one config module.
 * @param yamlSourceService - the core's one YAML parser.
 * @returns the generator's wiring.
 */
function createGeneratorWiring(
  commonParts: ICommonParts,
  configModule: IConfigModule,
  yamlSourceService: YamlSourceService,
): IGeneratorWiring {
  const openapiModule = createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null));
  const sdkModelModule = createSdkModelModule(openapiModule, configModule);
  const { sdkModelBuilderService, modelNamingService } = sdkModelModule;
  return {
    sharedParts: {
      ...commonParts,
      configModule,
      openapiModule,
      sdkModelBuilderService,
      modelNamingService,
    },
    sdkModelModule,
    yamlSourceService,
  };
}

/**
 * The generator's methods, each of which imports the generator when it is first called.
 *
 * @param options - the front end's bindings.
 * @param wiring - makes the parts the generator shares with the rest of the core.
 * @returns one method per generator method; they share one import and one generator.
 */
function createLoadingGeneratorMethods(
  options: ICoreOptions,
  wiring: () => IGeneratorWiring,
): IGeneratorMethods {
  let loading: Promise<IGeneratorMethods> | undefined;
  const load = (): Promise<IGeneratorMethods> =>
    (loading ??= import('./generator.wiring.js').then(({ createGeneratorMethods }) =>
      createGeneratorMethods(options, wiring()),
    ));
  return {
    inspectModel: async (request) => (await load()).inspectModel(request),
    build: async (request) => (await load()).build(request),
    init: async (request) => (await load()).init(request),
    lint: async (request) => (await load()).lint(request),
    fixLint: async (request) => (await load()).fixLint(request),
    transformSpec: async (request) => (await load()).transformSpec(request),
    watchLint: async (...args) => (await load()).watchLint(...args),
    watchFixLint: async (...args) => (await load()).watchFixLint(...args),
    runConformance: async (request) => (await load()).runConformance(request),
    diff: async (request) => (await load()).diff(request),
    preview: async (request) => (await load()).preview(request),
    watchPreview: async (...args) => (await load()).watchPreview(...args),
    serveDocs: async (...args) => (await load()).serveDocs(...args),
    migrate: async (request) => (await load()).migrate(request),
    adopt: async (request) => (await load()).adopt(request),
    resumeAdoption: async (request) => (await load()).resumeAdoption(request),
    rollBackAdoption: async (request) => (await load()).rollBackAdoption(request),
    releaseStatus: async (request) => (await load()).releaseStatus(request),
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
