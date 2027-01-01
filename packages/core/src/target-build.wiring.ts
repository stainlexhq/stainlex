import { createArtefactsModule, ReadmeBlockUnitService } from '@stainlex/artefacts';
import { targetDependencies, typescriptTarget } from '@stainlex/config';
import { createMockServerModule } from '@stainlex/mock-server';
import {
  DockerRegistryPublisher,
  GoRegistryPublisher,
  GoreleaserRegistryPublisher,
  JsrRegistryPublisher,
  NpmRegistryPublisher,
  PypiRegistryPublisher,
  ReleaseDoctorService,
} from '@stainlex/release';
import { createSdkJsonModule } from '@stainlex/sdk-json';
import type { ModelNamingService } from '@stainlex/sdk-model';
import { cliTarget, createCliModule } from '@stainlex/target-cli';
import { createDocsModule } from '@stainlex/target-docs';
import { createGoModule, goTarget } from '@stainlex/target-go';
import { createOpenApiModule } from '@stainlex/target-openapi';
import { createPythonModule, pythonTarget } from '@stainlex/target-python';
import { createTypescriptModule } from '@stainlex/target-typescript';
import {
  isSdkTargetWriter,
  type ITargetWriter,
  type IWriterKitModule,
  NodeFileSystem,
  TargetReleaseState,
} from '@stainlex/writer-kit';

import { checkCommandTimeoutMs } from './constants/check-command-timeout.constant.js';
import { resolveGoToolchain } from './constants/go-toolchain.constant.js';
import { resolvePythonRuntimeLeg } from './constants/python-runtime-leg.constant.js';
import type { ITargetBuildWiringInputs } from './interfaces/i-target-build-wiring-inputs.js';
import type { ITargetBuildWiring } from './interfaces/i-target-build-wiring.js';
import type { ITargetCheckWiring } from './interfaces/i-target-check-wiring.js';
import type { ITargetModules } from './interfaces/i-target-modules.js';
import type { ITargetRegistryPublisher } from './interfaces/i-target-registry-publisher.js';
import { CheckCommandRunnerService } from './services/check-command-runner.service.js';
import { CheckWorkspaceService } from './services/check-workspace.service.js';
import type { ChildProcessService } from './services/child-process.service.js';
import { DependencyTargetService } from './services/dependency-target.service.js';
import { EnvService } from './services/env.service.js';
import { ProjectCheckService } from './services/project-check.service.js';
import { PythonCheckEnvironmentService } from './services/python-check-environment.service.js';
import { ReadmeBlockCheckService } from './services/readme-block-check.service.js';
import { SnippetCheckService } from './services/snippet-check.service.js';
import { SdkJsonBuildService } from './services/sdk-json-build.service.js';
import { TargetBuildService } from './services/target-build.service.js';
import { TargetCheckService } from './services/target-check.service.js';
import { ShapeMemberService } from './services/shape-member.service.js';
import { SkippedMemberCascadeService } from './services/skipped-member-cascade.service.js';
import { SkippedReadmeExampleService } from './services/skipped-readme-example.service.js';
import { TargetFindingMapperService } from './services/target-finding-mapper.service.js';
import { UnsupportedSkipService } from './services/unsupported-skip.service.js';
import { ToolchainService } from './services/toolchain.service.js';

/**
 * Creates the target packages and lists what the core registers of them.
 *
 * @param modelNamingService - the one model naming service, which every target cases names with.
 * @returns the writers, the shipped ones among them, the conformance drivers and the snippet sources
 *   SDKJSON is built from (M8 task 720), in registry order:
 *   TypeScript, then the Python (M4 task 325, shipped by 520-P) and Go (M4 task 326, shipped by 520-G) writers,
 *   then the CLI writer (M8 task 713, shipped by M10 task 831), whose conformance driver is registered (task 728) with
 *   that of the MCP server the TypeScript writer writes, keyed `mcp` (M9 task 762), then the docs
 *   site's (M20 task 1546) and the OpenAPI document's (task 1556), shipped by task 1568, with no conformance driver.
 *   The Python driver runs on the runtime leg `STAINLEX_PYTHON_VERSION` and `STAINLEX_PYDANTIC_MAJOR`
 *   name (M5 task 426), 3.14 with Pydantic v2 when they are unset. The Go driver compiles on the
 *   `GOTOOLCHAIN` stainlex inherits (M5 task 461), `local` when it is unset.
 * @throws PythonRuntimeLegInvalidException when either variable holds a value the leg cannot take.
 */
export function createTargetModules(modelNamingService: ModelNamingService): ITargetModules {
  const typescriptModule = createTypescriptModule(modelNamingService);
  const pythonModule = createPythonModule(
    modelNamingService,
    resolvePythonRuntimeLeg(new EnvService().resolveProcessEnvironment()),
  );
  const goToolchain = resolveGoToolchain(new EnvService().resolveProcessEnvironment());
  const goModule = createGoModule(modelNamingService, goToolchain);
  const cliModule = createCliModule(modelNamingService, goToolchain);
  // Typed as the port, so the filter below keeps the preview writers out of the shipped ones. The
  // CLI follows Go: a dependency is written and skipped before its dependent (M8 task 733).
  const writers: ITargetWriter[] = [
    typescriptModule.typeScriptWriter,
    pythonModule.pythonWriter,
    goModule.goWriter,
    cliModule.cliWriter,
    createDocsModule().docsWriter,
    createOpenApiModule().openApiWriter,
  ];
  return {
    writers,
    shippedWriters: writers.filter(
      ({ releaseState }) => releaseState === TargetReleaseState.shipped,
    ),
    drivers: [
      typescriptModule.typeScriptConformanceDriver,
      pythonModule.pythonConformanceDriver,
      goModule.goConformanceDriver,
      cliModule.cliConformanceDriver,
      typescriptModule.mcpConformanceDriver,
    ],
    snippetSources: [
      {
        language: typescriptTarget,
        codeSnippetService: typescriptModule.codeSnippetService,
        languageProfile: typescriptModule.typeScriptWriter.languageProfile,
      },
      {
        language: pythonTarget,
        codeSnippetService: pythonModule.codeSnippetService,
        languageProfile: pythonModule.pythonWriter.languageProfile,
      },
      {
        language: goTarget,
        codeSnippetService: goModule.codeSnippetService,
        languageProfile: goModule.goWriter.languageProfile,
      },
    ],
  };
}

/**
 * Wires the check runner and, over it, the target builds.
 *
 * @param writers - the registered writers, in registry order.
 * @param writerKitModule - the output file writer.
 * @param targetParts - the version and the spec pointer service.
 * @param childProcessService - runs every check command, so `stop` can kill them.
 * @returns the check runner, which the conformance run also uses, and the target build service.
 *   The check runner and the mock server both search the `node_modules` directory
 *   `STAINLEX_TOOLCHAIN_NODE_MODULES` names first (M6 task 596).
 */
export function createTargetBuildWiring(
  writers: readonly ITargetWriter[],
  writerKitModule: IWriterKitModule,
  targetParts: ITargetBuildWiringInputs,
  childProcessService: ChildProcessService,
): ITargetBuildWiring {
  const envService = new EnvService();
  const toolchainService = new ToolchainService(envService);
  const checkCommandRunnerService = new CheckCommandRunnerService(
    writerKitModule.targetWriterRegistryService,
    childProcessService,
    toolchainService,
    checkCommandTimeoutMs,
  );
  const pythonCheckEnvironmentService = new PythonCheckEnvironmentService({
    processRunner: childProcessService,
    toolchainService,
    cacheDirectory: envService.resolveCacheDirectory(),
    timeoutMs: checkCommandTimeoutMs,
    listener: targetParts.checkEnvironmentListener,
  });
  return {
    checkCommandRunnerService,
    pythonCheckEnvironmentService,
    targetBuildService: createTargetBuildService(writers, targetParts, writerKitModule, {
      checkCommandRunnerService,
      childProcessService,
      resolveToolchainModulesDirectory: () => toolchainService.resolveModulesDirectory(),
      pythonCheckEnvironmentService,
      checkWorkspaceService: new CheckWorkspaceService({
        checkCommandRunnerService,
        processRunner: childProcessService,
        toolchainService,
        cacheDirectory: envService.resolveCacheDirectory(),
        timeoutMs: checkCommandTimeoutMs,
      }),
      projectCheckService: new ProjectCheckService({
        processRunner: childProcessService,
        toolchain: toolchainService,
        fileSystem: new NodeFileSystem(),
        clock: targetParts.clock,
        timeoutMs: checkCommandTimeoutMs,
      }),
    }),
  };
}

/**
 * Wires the target builds: the writers, the artefacts, the output writer and the target checks.
 *
 * @param writers - the registered writers, in registry order. Each gets the artefacts built from
 *   its own language profile, so each target gets exactly the artefacts its profile provides, in its
 *   own language (ruling ON-25). A writer with no language profile gets none.
 * @param targetParts - the version and the spec pointer service.
 * @param writerKitModule - the output file writer.
 * @param checkWiring - the check runner and the child-process service: every check command, the
 *   README block check's compiler and the mock server run through the one child-process service,
 *   so `stop` can kill them.
 * @returns the target build service, each writer with the registry publishers of its target.
 */
function createTargetBuildService(
  writers: readonly ITargetWriter[],
  targetParts: ITargetBuildWiringInputs,
  writerKitModule: IWriterKitModule,
  checkWiring: ITargetCheckWiring,
): TargetBuildService {
  const {
    checkCommandRunnerService,
    childProcessService,
    resolveToolchainModulesDirectory,
    pythonCheckEnvironmentService,
    checkWorkspaceService,
    projectCheckService,
  } = checkWiring;
  const registryPublishers = createRegistryPublishers();
  const shapeMemberService = new ShapeMemberService();
  const unsupportedSkipService = new UnsupportedSkipService(
    shapeMemberService,
    new SkippedMemberCascadeService(shapeMemberService),
    new SkippedReadmeExampleService(shapeMemberService),
  );
  return new TargetBuildService({
    shapeMemberService,
    sdkJsonBuildService: new SdkJsonBuildService(
      createSdkJsonModule().sdkJsonService,
      targetParts.snippetSources,
      unsupportedSkipService,
    ),
    unsupportedSkipService,
    generatorVersion: targetParts.generatorVersion,
    targetFindingMapperService: new TargetFindingMapperService(targetParts.specPointerService),
    releaseDoctorService: new ReleaseDoctorService(),
    dependencyTargetService: new DependencyTargetService(targetDependencies),
    writerArtefacts: writers.map((writer) => ({
      writer,
      artefactsModule: isSdkTargetWriter(writer)
        ? createArtefactsModule(writer.languageProfile, targetParts.specPointerService)
        : null,
      registryPublishers: registryPublishers
        .filter(({ target }) => target === writer.target)
        .map(({ registryPublisher }) => registryPublisher),
    })),
    outputFileWriterService: writerKitModule.outputFileWriterService,
    targetCheckService: new TargetCheckService({
      checkCommandRunnerService,
      readmeBlockCheckService: new ReadmeBlockCheckService(
        new ReadmeBlockUnitService(),
        childProcessService,
        checkCommandRunnerService,
        checkCommandTimeoutMs,
      ),
      snippetCheckService: new SnippetCheckService(checkCommandRunnerService),
      mockServer: createMockServerModule(childProcessService, resolveToolchainModulesDirectory)
        .mockServer,
      pythonCheckEnvironmentService,
      checkWorkspaceService,
      projectCheckService,
    }),
  });
}

/**
 * Binds `IRegistryPublisher` (F39): each adapter, with the target whose output carries its files.
 *
 * @returns npm for TypeScript (M6 task 579) and JSR, Docker for its MCP server's image (M9 task 758), and PyPI for Python (580), Go (581, tag-only: it writes no file) and
 *   GoReleaser for the CLI (M10 task 820).
 */
function createRegistryPublishers(): readonly ITargetRegistryPublisher[] {
  return [
    { target: typescriptTarget, registryPublisher: new NpmRegistryPublisher() },
    { target: typescriptTarget, registryPublisher: new JsrRegistryPublisher() },
    { target: typescriptTarget, registryPublisher: new DockerRegistryPublisher() },
    { target: pythonTarget, registryPublisher: new PypiRegistryPublisher() },
    { target: goTarget, registryPublisher: new GoRegistryPublisher() },
    { target: cliTarget, registryPublisher: new GoreleaserRegistryPublisher() },
  ];
}
