import { KeyPathService, StainlessFileScanService } from '@stainlex/config';
import { specPointerService } from '@stainlex/openapi';
import { ReleaseJsonService, ReleaseManifestService } from '@stainlex/release';
import { YamlEditService, type YamlSourceService } from '@stainlex/source-positions';

import { createSpecAnnotationConversionService } from './annotation.wiring.js';
import { speakeasyAnnotationRules } from './constants/speakeasy-annotation-rules.constant.js';
import type { IImportGuessServices } from './interfaces/i-import-guess-services.js';
import type { ISdkNameRules } from './interfaces/i-sdk-name-rules.js';
import type { IImportPipelineParts } from './interfaces/i-import-pipeline-parts.js';
import type { IImportPipelineWiringParts } from './interfaces/i-import-pipeline-wiring-parts.js';
import type { IConfigImporter } from './ports/config-importer.port.js';
import { FernAnnotationFindingService } from './services/fern-annotation-finding.service.js';
import { FernAnnotationRulesService } from './services/fern-annotation-rules.service.js';
import { FernClientRuleService } from './services/fern-client-rule.service.js';
import { FernCliTargetMapperService } from './services/fern-cli-target-mapper.service.js';
import { FernConfigFileReaderService } from './services/fern-config-file-reader.service.js';
import { FernConfigFragmentService } from './services/fern-config-fragment.service.js';
import { FernGeneratorMapperService } from './services/fern-generator-mapper.service.js';
import { FernOperationRuleService } from './services/fern-operation-rule.service.js';
import { FernPaginationRuleService } from './services/fern-pagination-rule.service.js';
import { FernProjectMapperService } from './services/fern-project-mapper.service.js';
import { FernProjectReaderService } from './services/fern-project-reader.service.js';
import { FernSpecTransformService } from './services/fern-spec-transform.service.js';
import { FernConfigImporter } from './services/fern.config-importer.js';
import { IgnoreFileService } from './services/ignore-file.service.js';
import { ImportDetectionService } from './services/import-detection.service.js';
import { ImportedConfigMergeService } from './services/imported-config-merge.service.js';
import { ImportFileMoverService } from './services/import-file-mover.service.js';
import { ImportPipelineService } from './services/import-pipeline.service.js';
import { ImportPlanApplyService } from './services/import-plan-apply.service.js';
import { ImportSpecGuessService } from './services/import-spec-guess.service.js';
import { ImportTargetCompletionService } from './services/import-target-completion.service.js';
import { MigrationRewriteService } from './services/migration-rewrite.service.js';
import { MintlifyConfigImporter } from './services/mintlify.config-importer.js';
import { MintlifyConfigReaderService } from './services/mintlify-config-reader.service.js';
import { MintlifyOpenapiSectionService } from './services/mintlify-openapi-section.service.js';
import { NewTargetSetupService } from './services/new-target-setup.service.js';
import { OverlayTransformService } from './services/overlay-transform.service.js';
import { RootMergeTransformService } from './services/root-merge-transform.service.js';
import { SpeakeasyFindingService } from './services/speakeasy-finding.service.js';
import { SpeakeasyGenMappingService } from './services/speakeasy-gen-mapping.service.js';
import { SpeakeasyImportChecklistService } from './services/speakeasy-import-checklist.service.js';
import { SpeakeasyImportFilesService } from './services/speakeasy-import-files.service.js';
import { SpeakeasyOverlayService } from './services/speakeasy-overlay.service.js';
import { SpeakeasyProjectReaderService } from './services/speakeasy-project-reader.service.js';
import { SpeakeasySpecPrepareService } from './services/speakeasy-spec-prepare.service.js';
import { SpeakeasyTargetSelectionService } from './services/speakeasy-target-selection.service.js';
import { SpeakeasyWorkflowMappingService } from './services/speakeasy-workflow-mapping.service.js';
import { SpeakeasyConfigImporter } from './services/speakeasy.config-importer.js';
import { SpecCodeSamplesService } from './services/spec-code-samples.service.js';
import { StainlessConfigDerivationService } from './services/stainless-config-derivation.service.js';
import { StainlessImportChecklistService } from './services/stainless-import-checklist.service.js';
import { StainlessImportSourceService } from './services/stainless-import-source.service.js';
import { StainlessWorkspaceRewriteService } from './services/stainless-workspace-rewrite.service.js';
import { StainlessConfigImporter } from './services/stainless.config-importer.js';
import { WorkingTreeGuardService } from './services/working-tree-guard.service.js';

/**
 * Wires the import pipeline `init` and `migrate` share (M19 design §4.2, D183).
 *
 * @param parts - the git service, the readers, the bootstrap's guesses and the option-name rule.
 * @returns the pipeline.
 */
export function createImportPipelineService(
  parts: IImportPipelineWiringParts,
): ImportPipelineService {
  return new ImportPipelineService(createImportPipelineParts(parts));
}

/**
 * Builds the pipeline's collaborators: the registered importers, the detection over them, the one
 * shared guess and merge for foreign sources, and the guarded apply step.
 *
 * @param parts - the git service, the readers, the bootstrap's guesses and the option-name rule.
 * @returns the collaborators.
 */
export function createImportPipelineParts(parts: IImportPipelineWiringParts): IImportPipelineParts {
  const { gitRepositoryService, yamlSourceService, specLoaderService, bootstrapModule } = parts;
  const importTargetCompletionService = createImportTargetCompletionService(
    yamlSourceService,
    parts.sdkNameRules,
  );
  const shared: IImportGuessServices = {
    importSpecGuessService: new ImportSpecGuessService({
      specLoaderService,
      bootstrapModule,
      isClientOptionNameFree: (optionName, schemeNames) =>
        parts.isClientOptionNameFree(optionName, schemeNames),
      isModelNameFree: (target, className) => parts.sdkNameRules.isModelNameFree(target, className),
      guessOrganizationName: (title, collector) =>
        importTargetCompletionService.guessOrganizationName(title, collector),
    }),
    importedConfigMergeService: new ImportedConfigMergeService(
      bootstrapModule.initYamlEmitterService,
      new YamlEditService(),
      yamlSourceService,
      new KeyPathService(),
    ),
  };
  const configImporters = createConfigImporters(parts, shared);
  return {
    ...shared,
    configImporters,
    importDetectionService: new ImportDetectionService(configImporters),
    importPlanApplyService: new ImportPlanApplyService(
      new WorkingTreeGuardService(gitRepositoryService),
      new ImportFileMoverService(gitRepositoryService, parts.undoShell),
    ),
    stainlessImportSourceService: new StainlessImportSourceService(
      new StainlessFileScanService(),
      gitRepositoryService,
    ),
    specCodeSamplesService: new SpecCodeSamplesService(new YamlEditService()),
    importTargetCompletionService,
    newTargetSetupService: new NewTargetSetupService(yamlSourceService, new YamlEditService()),
    yamlSourceService,
  };
}

/**
 * Wires the service that settles the keys a target needs, for the import pipeline and the config
 * `init` guesses.
 *
 * @param yamlSourceService - reads the config text.
 * @param sdkNameRules - which guessed names the targets accept.
 * @returns the service.
 */
export function createImportTargetCompletionService(
  yamlSourceService: YamlSourceService,
  sdkNameRules: ISdkNameRules,
): ImportTargetCompletionService {
  return new ImportTargetCompletionService(yamlSourceService, new YamlEditService(), sdkNameRules);
}

/**
 * Wires the config importers, one per import source (M19 design §4.1): a new source is one line here.
 *
 * @param parts - the git service (the Stainless checklist's `git grep`, and `git ls-files` for the
 *   ignore-file globs), the config module and the YAML reader.
 * @param shared - the one guess and merge every importer that fills from the spec bootstrap uses.
 * @returns the importers, in the order `init` detects and lists them.
 */
export function createConfigImporters(
  parts: IImportPipelineWiringParts,
  shared: IImportGuessServices,
): readonly IConfigImporter[] {
  const overlayTransformService = new OverlayTransformService(
    parts.transformTargetService,
    specPointerService,
    new RootMergeTransformService(),
  );
  const yamlEditService = new YamlEditService();
  const stainlessFileScanService = new StainlessFileScanService();
  const newTargetSetupService = new NewTargetSetupService(parts.yamlSourceService, yamlEditService);
  return [
    new StainlessConfigImporter({
      stainlessFileScanService,
      stainlessImportSourceService: new StainlessImportSourceService(
        stainlessFileScanService,
        parts.gitRepositoryService,
      ),
      stainlessConfigDerivationService: new StainlessConfigDerivationService(
        new MigrationRewriteService(yamlEditService),
        stainlessFileScanService,
        newTargetSetupService,
      ),
      newTargetSetupService,
      stainlessWorkspaceRewriteService: new StainlessWorkspaceRewriteService(newTargetSetupService),
      stainlessImportChecklistService: new StainlessImportChecklistService(
        parts.gitRepositoryService,
      ),
    }),
    createFernImporter(parts, shared, overlayTransformService),
    createSpeakeasyImporter(parts, shared, overlayTransformService),
    new MintlifyConfigImporter({
      mintlifyConfigReaderService: new MintlifyConfigReaderService(parts.yamlSourceService),
      mintlifyOpenapiSectionService: new MintlifyOpenapiSectionService(
        parts.yamlSourceService,
        overlayTransformService,
      ),
      yamlEditService,
    }),
  ];
}

/**
 * Wires the Fern importer (tasks 1517, 1518) over the shared guess and merge.
 *
 * @param parts - the config module, the YAML reader and the git service.
 * @param shared - the shared guess and merge.
 * @param overlayTransformService - translates Fern's overlays into transforms.
 * @returns the importer.
 */
function createFernImporter(
  parts: IImportPipelineWiringParts,
  shared: IImportGuessServices,
  overlayTransformService: OverlayTransformService,
): FernConfigImporter {
  const { yamlSourceService, gitRepositoryService } = parts;
  const findingService = new FernAnnotationFindingService();
  const fernCliTargetMapperService = new FernCliTargetMapperService();
  const rulesService = new FernAnnotationRulesService({
    findingService,
    paginationRuleService: new FernPaginationRuleService(),
    operationRuleService: new FernOperationRuleService(findingService),
    clientRuleService: new FernClientRuleService(findingService),
  });
  return new FernConfigImporter({
    ...shared,
    fernProjectReaderService: new FernProjectReaderService({
      yamlSourceService,
      fernConfigFileReaderService: new FernConfigFileReaderService(),
      fernProjectMapperService: new FernProjectMapperService(
        new FernGeneratorMapperService(fernCliTargetMapperService),
        fernCliTargetMapperService,
      ),
    }),
    fernConfigFragmentService: new FernConfigFragmentService(),
    annotationRules: rulesService.rules,
    specAnnotationConversionService: createSpecAnnotationConversionService(
      parts.configModule,
      specPointerService,
    ),
    fernSpecTransformService: new FernSpecTransformService(
      yamlSourceService,
      overlayTransformService,
      new RootMergeTransformService(),
    ),
    ignoreFileService: new IgnoreFileService(),
    trackedFileLister: {
      list: (directory) => gitRepositoryService.workingTree.listTrackedFiles(directory),
    },
  });
}

/**
 * Wires the Speakeasy importer (tasks 1519, 1520) over the shared guess and merge.
 *
 * @param parts - the config module, the YAML reader and the git service.
 * @param shared - the shared guess and merge.
 * @param overlayTransformService - translates Speakeasy's overlays into transforms.
 * @returns the importer.
 */
function createSpeakeasyImporter(
  parts: IImportPipelineWiringParts,
  shared: IImportGuessServices,
  overlayTransformService: OverlayTransformService,
): SpeakeasyConfigImporter {
  const { yamlSourceService, gitRepositoryService } = parts;
  const findingService = new SpeakeasyFindingService();
  return new SpeakeasyConfigImporter({
    ...shared,
    speakeasyProjectReaderService: new SpeakeasyProjectReaderService(yamlSourceService),
    speakeasyTargetSelectionService: new SpeakeasyTargetSelectionService(findingService),
    speakeasyWorkflowMappingService: new SpeakeasyWorkflowMappingService(findingService),
    speakeasyGenMappingService: new SpeakeasyGenMappingService(findingService),
    speakeasyOverlayService: new SpeakeasyOverlayService(
      yamlSourceService,
      overlayTransformService,
      findingService,
    ),
    speakeasyImportChecklistService: new SpeakeasyImportChecklistService(),
    speakeasyFindingService: findingService,
    ignoreFileService: new IgnoreFileService(),
    specAnnotationConversionService: createSpecAnnotationConversionService(
      parts.configModule,
      specPointerService,
    ),
    speakeasySpecPrepareService: new SpeakeasySpecPrepareService(),
    speakeasyImportFilesService: new SpeakeasyImportFilesService(
      new ReleaseManifestService(new ReleaseJsonService()),
      findingService,
    ),
    annotationRules: speakeasyAnnotationRules,
    listTrackedFiles: (directory) => gitRepositoryService.workingTree.listTrackedFiles(directory),
  });
}
