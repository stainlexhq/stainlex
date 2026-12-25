import { keyOwnership } from '@stainlex/config';
import type { ISdkModelModule } from '@stainlex/sdk-model';
import {
  createMigrateModule,
  type IMigrateModule,
  type IParityCheckEnvironmentLessor,
  type IParityWriterCheck,
  MigrationKeyStatus,
} from '@stainlex/migrate';
import { createMockServerModule } from '@stainlex/mock-server';
import {
  GitBranchService,
  GithubGitHost,
  GitRepositoryService,
  type IReviewRequestHost,
  LocalGitHost,
} from '@stainlex/repo';
import type { YamlSourceService } from '@stainlex/source-positions';
import { NodeFileSystem } from '@stainlex/writer-kit';

import { baselineCheckOutputLimitChars } from './constants/baseline-check-output-limit.constant.js';
import { githubApiUrlVariable, githubTokenVariable } from './constants/adoption-forge.constant.js';
import { checkCommandTimeoutMs } from './constants/check-command-timeout.constant.js';
import type { IBuildPipeline } from './interfaces/i-build-pipeline.js';
import type { IAdoptOutcome } from './interfaces/i-adopt-outcome.js';
import type { IAdoptionWiring } from './interfaces/i-adoption-wiring.js';
import type { IConfigKeyClassification } from './interfaces/i-config-key-classification.js';
import type { IPipelineParts } from './interfaces/i-pipeline-parts.js';
import type { IStainlexCore } from './interfaces/i-stainlex-core.js';
import type { IWriterCheckWiring } from './interfaces/i-writer-check-wiring.js';
import { leaseBaselineCheckEnvironment } from './services/baseline-environment-lease.function.js';
import { AdoptionInputService } from './services/adoption-input.service.js';
import { AdoptionResumeService } from './services/adoption-resume.service.js';
import { AdoptionService } from './services/adoption.service.js';
import { AdoptionStepsService } from './services/adoption-steps.service.js';
import type { ChildProcessService } from './services/child-process.service.js';
import type { PythonCheckEnvironmentService } from './services/python-check-environment.service.js';
import { MigrateCommandService } from './services/migrate-command.service.js';
import { EnvService } from './services/env.service.js';
import type { InitImportService } from './services/init-import.service.js';
import { PlannedProjectService } from './services/planned-project.service.js';
import type { StainlessProjectService } from './services/stainless-project.service.js';
import { ToolchainService } from './services/toolchain.service.js';
import { createWriterCheck } from './writer-check.wiring.js';

/** The pipeline methods {@link createMigrateMethod} binds. */
type MigrateMethodName =
  'adopt' | 'migrate' | 'describeConfigKey' | 'resumeAdoption' | 'rollBackAdoption';

/** What {@link createMigrateMethod} needs beside the pipeline: each is built once by the caller. */
type MigrateWiring = readonly [
  ISdkModelModule,
  YamlSourceService,
  IWriterCheckWiring,
  InitImportService,
  StainlessProjectService,
];

/**
 * Binds `migrate` to `MigrateCommandService`, `describeConfigKey` to the migrate classification, and
 * `adopt`, `adopt --resume` and `adopt --rollback` to the adoption services, over the migrate module
 * and the build.
 *
 * @param pipelineParts - the shared config, openapi and diagnostics modules and path service.
 * @param buildPipeline - its build service runs the source stages the report's findings come from and
 *   builds T1; its Python check environment is the one the parity compile check type-checks in.
 * @param sdkModelModule - the SDK model's services, whose extension scan lists the extensions a spec uses.
 * @param yamlSourceService - parses `adopt`'s exported transformed spec.
 * @param writerCheckWiring - the writers and the check runner, for T1's writer check (task 633).
 * @param initImportService - plans and applies `migrate`'s import, the one `init` runs (D183).
 * @param stainlessProjectService - finds the project a `--config` of another folder names.
 * @returns the pipeline methods.
 */
export function createMigrateMethod(
  pipelineParts: IPipelineParts,
  buildPipeline: IBuildPipeline,
  [
    sdkModelModule,
    yamlSourceService,
    writerCheckWiring,
    initImportService,
    stainlessProjectService,
  ]: MigrateWiring,
): Pick<IStainlexCore, MigrateMethodName> {
  const { childProcessService } = pipelineParts;
  const { buildService, pythonCheckEnvironmentService } = buildPipeline;
  const gitRepositoryService = new GitRepositoryService(childProcessService, 'git');
  const envService = new EnvService();
  const toolchain = new ToolchainService(envService);
  const migrateModule = createMigrateModule(
    pipelineParts.configModule,
    {
      fileSystem: new NodeFileSystem(),
      gitRepositoryService,
      gitBranchService: new GitBranchService(childProcessService, 'git'),
    },
    pipelineParts.clock,
    {
      processRunner: childProcessService,
      toolchain,
      mockServer: createMockServerModule(childProcessService, () =>
        toolchain.resolveModulesDirectory(),
      ).mockServer,
      limits: { timeoutMs: checkCommandTimeoutMs, outputLimitChars: baselineCheckOutputLimitChars },
      inheritedPythonPath: envService.resolveProcessEnvironment().PYTHONPATH ?? null,
      checkEnvironments: createParityCheckEnvironments(
        pipelineParts,
        writerCheckWiring,
        pythonCheckEnvironmentService,
      ),
    },
  );
  const migrateCommandService = new MigrateCommandService({
    buildService,
    migrateModule,
    initImportService,
    stainlessProjectService,
    plannedProjectService: new PlannedProjectService(
      pipelineParts.configModule.workspaceDiscoveryService,
    ),
    openapiModule: pipelineParts.openapiModule,
    diagnosticsModule: pipelineParts.diagnosticsModule,
    extensionScanService: sdkModelModule.extensionScanService,
    workspaceRelativePathService: pipelineParts.workspaceRelativePathService,
  });
  return {
    migrate: bindOfflineMigrate(childProcessService, migrateCommandService),
    describeConfigKey: (keyPath) => describeConfigKey(pipelineParts, migrateModule, keyPath),
    ...createAdoptionMethods({
      pipelineParts,
      buildService,
      migrateModule,
      gitRepositoryService,
      envService,
      yamlSourceService,
      writerCheckWiring,
    }),
  };
}

/**
 * Binds `migrate` to run with no network: it only reads files and repositories, and has no `--offline` to say so.
 *
 * @param childProcessService - keeps every child of the run, git above all, off the network.
 * @param migrateCommandService - writes the report.
 * @returns the pipeline method.
 */
function bindOfflineMigrate(
  childProcessService: ChildProcessService,
  migrateCommandService: MigrateCommandService,
): IStainlexCore['migrate'] {
  return (request) => childProcessService.runOffline(() => migrateCommandService.migrate(request));
}

/**
 * Classifies one config key path through the migrate classification (M11 task 845).
 *
 * @param pipelineParts - its config module's key ownership registry suggests the nearest documented key.
 * @param migrateModule - its classification service decides the status, owner and diagnostic.
 * @param keyPath - the key, as a config writes it.
 * @returns the classification, with the owner's phase from the generated key ownership.
 */
function describeConfigKey(
  pipelineParts: IPipelineParts,
  migrateModule: IMigrateModule,
  keyPath: string,
): IConfigKeyClassification {
  const classified = migrateModule.migrationClassificationService.classifyKey(keyPath);
  const isUndocumented = classified.status === MigrationKeyStatus.undocumented;
  return {
    keyPath,
    status: classified.status,
    owner: classified.owner,
    phase: keyOwnership.find(({ feature }) => feature === classified.owner)?.phase ?? null,
    diagnosticCode: classified.diagnosticCode,
    replacement: classified.replacement,
    nearestDocumentedKey: isUndocumented
      ? pipelineParts.configModule.keyOwnershipRegistryService.nearestDocumentedKey(keyPath)
      : null,
  };
}

/**
 * Binds the parity compile check's Python check environment to the one `build` and `diff` use (M18
 * task 1357): the same cached venv and pinned pyright, never a pyright on `PATH`.
 *
 * @param pipelineParts - the diagnostics module whose collector receives the environment's findings.
 * @param writerCheckWiring - the writers, whose check commands say which target needs an environment.
 * @param pythonCheckEnvironmentService - prepares the environment.
 * @returns the lessor the parity runner takes its environment from.
 */
function createParityCheckEnvironments(
  pipelineParts: IPipelineParts,
  writerCheckWiring: IWriterCheckWiring,
  pythonCheckEnvironmentService: PythonCheckEnvironmentService,
): IParityCheckEnvironmentLessor {
  return {
    lease: (target, sdkPath) =>
      leaseBaselineCheckEnvironment(
        {
          parts: { writers: writerCheckWiring.writers, pythonCheckEnvironmentService },
          target,
          sdkPath,
          isOffline: false,
        },
        pipelineParts.diagnosticsModule.createCollector(),
      ),
  };
}

/**
 * Binds `adopt` to `AdoptionService` and `adopt --resume` and `--rollback` to
 * `AdoptionResumeService`, both concluding through `AdoptionStepsService` (task 628-W).
 *
 * @param wiring - the pipeline parts, the build, the migrate module, git, the environment, the
 *   YAML parser and the writer check's wiring.
 * @returns the pipeline methods.
 */
function createAdoptionMethods(
  wiring: IAdoptionWiring,
): Pick<IStainlexCore, 'adopt' | 'resumeAdoption' | 'rollBackAdoption'> {
  const { pipelineParts, buildService, migrateModule, gitRepositoryService } = wiring;
  const createHost = (forgeRepository: string | null): IReviewRequestHost =>
    createForgeHost(wiring.envService, forgeRepository);
  const gitBranchService = new GitBranchService(pipelineParts.childProcessService, 'git');
  const adoptionStepsService = new AdoptionStepsService({
    migrateModule,
    diagnosticsModule: pipelineParts.diagnosticsModule,
    gitRepositoryService,
    gitBranchService,
    generatorVersion: pipelineParts.generatorVersion,
    createForgeHost: createHost,
    createWriterCheck: (target, model): IParityWriterCheck | null =>
      createWriterCheck(wiring.writerCheckWiring, target, model),
  });
  const adoptionService = new AdoptionService({
    adoptionInputService: new AdoptionInputService({
      buildService,
      openapiModule: pipelineParts.openapiModule,
      yamlSourceService: wiring.yamlSourceService,
      gitRepositoryService,
    }),
    buildService,
    migrateModule,
    diagnosticsModule: pipelineParts.diagnosticsModule,
    adoptionStepsService,
  });
  const adoptionResumeService = new AdoptionResumeService({
    migrateModule,
    diagnosticsModule: pipelineParts.diagnosticsModule,
    gitRepositoryService,
    gitBranchService,
    createForgeHost: createHost,
    adoptionStepsService,
  });
  return {
    adopt: (request): Promise<IAdoptOutcome> => adoptionService.adopt(request),
    resumeAdoption: (request): Promise<IAdoptOutcome> => adoptionResumeService.resume(request),
    rollBackAdoption: (request): Promise<IAdoptOutcome> => adoptionResumeService.rollBack(request),
  };
}

/**
 * Builds the forge `adopt --push` opens the adoption PR on: GitHub at the target's
 * `production_repo`, with the token in `GITHUB_TOKEN` and the API at `GITHUB_API_URL` when set;
 * the local host, which prints nothing here, when the target names no `production_repo`.
 * GitHub is the only forge `adopt` names (stainlex's own choice, UNCONFIRMED).
 *
 * @param envService - reads the process environment.
 * @param forgeRepository - `owner/repo`, or `null`.
 * @returns the forge.
 */
function createForgeHost(
  envService: EnvService,
  forgeRepository: string | null,
): IReviewRequestHost {
  const [owner = '', repository = ''] = (forgeRepository ?? '').split('/');
  if (owner === '' || repository === '') {
    return new LocalGitHost(() => undefined);
  }
  const environment = envService.resolveProcessEnvironment();
  const apiBaseUrl = environment[githubApiUrlVariable];
  const hasApiBaseUrl = apiBaseUrl !== undefined && apiBaseUrl !== '';
  return new GithubGitHost({
    owner,
    repository,
    tokenInput: undefined,
    environmentToken: environment[githubTokenVariable],
    ...(hasApiBaseUrl ? { apiBaseUrl, uploadBaseUrl: apiBaseUrl } : {}),
  });
}
