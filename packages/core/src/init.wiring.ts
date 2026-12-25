import { createBootstrapModule, type IBootstrapModule } from '@stainlex/bootstrap';
import {
  createImportPipelineService,
  createImportTargetCompletionService,
  createReadmeSettingsConfigService,
  PosixUndoShell,
  PowershellUndoShell,
  SpecCodeSamplesService,
} from '@stainlex/migrate';
import { GitRepositoryService } from '@stainlex/repo';
import type { ISdkModelModule } from '@stainlex/sdk-model';
import { YamlEditService, type YamlSourceService } from '@stainlex/source-positions';
import { isSdkTargetWriter, type ITargetWriter } from '@stainlex/writer-kit';

import type { IBuildPipeline } from './interfaces/i-build-pipeline.js';
import type { ICoreOptions } from './interfaces/i-core-options.js';
import type { IPipelineParts } from './interfaces/i-pipeline-parts.js';
import type { IStainlexCore } from './interfaces/i-stainlex-core.js';
import type { IWriterCheckWiring } from './interfaces/i-writer-check-wiring.js';
import { createMigrateMethod } from './migrate.wiring.js';
import type { BuildService } from './services/build.service.js';
import { EnvService } from './services/env.service.js';
import { InitCommandService } from './services/init-command.service.js';
import { InitImportService } from './services/init-import.service.js';
import { InitOptionReportService } from './services/init-option-report.service.js';

/**
 * Binds the two setup entrances, `init` and `migrate` (with `adopt`), over one import pipeline (M19
 * design §4.2, D183), so `migrate --write` imports exactly as `init` does.
 *
 * @param options - the front end's options: the assist providers `init` may ask (none by default).
 * @param pipelineParts - the modules and services the commands share with the rest of the pipeline.
 * @param buildPipeline - the build service and the check environments.
 * @param wiring - the sdk-model module, the YAML parser, the writer check's wiring and the shipped
 *   writers (`init` enables the ones `--target` names, else `initTargets`).
 * @returns the pipeline methods.
 */
export function createSetupMethods(
  options: ICoreOptions,
  pipelineParts: IPipelineParts,
  buildPipeline: IBuildPipeline,
  wiring: readonly [
    ISdkModelModule,
    YamlSourceService,
    IWriterCheckWiring,
    readonly ITargetWriter[],
  ],
): Pick<IStainlexCore, 'init'> & ReturnType<typeof createMigrateMethod> {
  const [sdkModelModule, yamlSourceService, tools, shippedWriters] = wiring;
  const { configModule, openapiModule, childProcessService } = pipelineParts;
  const { buildService } = buildPipeline;
  const bootstrapModule = createBootstrapModule(
    openapiModule.specPointerService,
    configModule.editionService,
    new YamlEditService(),
    sdkModelModule.modelNamingService,
  );
  const sdkWriters = shippedWriters.filter(isSdkTargetWriter);
  const importPipelineService = createImportPipelineService({
    configModule,
    gitRepositoryService: new GitRepositoryService(childProcessService, 'git'),
    yamlSourceService,
    specLoaderService: openapiModule.specLoaderService,
    transformTargetService: openapiModule.transformTargetService,
    bootstrapModule,
    undoShell: new EnvService().isPosixShell() ? new PosixUndoShell() : new PowershellUndoShell(),
    isClientOptionNameFree: (optionName, schemeNames) =>
      sdkWriters.every(({ languageProfile }) =>
        languageProfile.isClientOptionNameFree(optionName, schemeNames),
      ),
  });
  const initImportService = new InitImportService({
    importPipelineService,
    configModule,
    diagnosticsModule: pipelineParts.diagnosticsModule,
    buildService,
    workspaceRelativePathService: pipelineParts.workspaceRelativePathService,
  });
  return {
    ...createInitMethod(options, shippedWriters, pipelineParts, [
      buildService,
      bootstrapModule,
      initImportService,
      yamlSourceService,
    ]),
    ...createMigrateMethod(pipelineParts, buildPipeline, [
      sdkModelModule,
      yamlSourceService,
      tools,
      initImportService,
    ]),
  };
}

/**
 * Binds `init` to `InitCommandService`, over the bootstrap module's guesses and emitter and the
 * import pipeline.
 *
 * @param options - the front end's options: the assist providers `init` may ask (none by default).
 * @param writers - the shipped writers; `init` enables the ones `--target` names, else `initTargets`.
 * @param pipelineParts - the modules and services `init` shares with the rest of the pipeline.
 * @param initWiring - the build service, the bootstrap module, the import service `migrate` shares
 *   and the YAML parser.
 * @returns the pipeline method.
 */
function createInitMethod(
  options: ICoreOptions,
  writers: readonly ITargetWriter[],
  pipelineParts: IPipelineParts,
  [buildService, bootstrapModule, initImportService, yamlSourceService]: readonly [
    BuildService,
    IBootstrapModule,
    InitImportService,
    YamlSourceService,
  ],
): Pick<IStainlexCore, 'init'> {
  const { configModule, openapiModule, diagnosticsModule } = pipelineParts;
  const initCommandService = new InitCommandService({
    configModule,
    openapiModule,
    diagnosticsModule,
    buildService,
    readmeSettingsConfigService: createReadmeSettingsConfigService(
      configModule,
      openapiModule.specPointerService,
      new YamlEditService(),
    ),
    importTargetCompletionService: createImportTargetCompletionService(yamlSourceService),
    initOptionReportService: new InitOptionReportService(configModule, diagnosticsModule),
    specCodeSamplesService: new SpecCodeSamplesService(new YamlEditService()),
    bootstrapModule,
    initImportService,
    writers,
    assistProviders: options.assistProviders ?? [],
  });
  return { init: (request) => initCommandService.init(request) };
}
