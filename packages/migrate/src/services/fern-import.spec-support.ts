import { createBootstrapModule } from '@stainlex/bootstrap';
import { createConfigModule, KeyPathService } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import {
  createOpenapiModule,
  NodeRemoteDocumentFetcher,
  SpecPointerService,
} from '@stainlex/openapi';
import { ModelNamingService } from '@stainlex/sdk-model';
import { createSourcePositionsModule, YamlEditService } from '@stainlex/source-positions';

import { annotationConfigTargets } from '../constants/annotation-config-targets.constant.js';
import type { IFernConfigImporterParts } from '../interfaces/i-fern-config-importer-parts.js';
import type { IImportContext } from '../interfaces/i-import-context.js';
import type { ITrackedFileLister } from '../ports/tracked-file-lister.port.js';
import { AnnotatedNodeWalkService } from './annotated-node-walk.service.js';
import { AnnotationRuleKeyService } from './annotation-rule-key.service.js';
import { AnnotationFragmentMergeService } from './annotation-fragment-merge.service.js';
import { FernAnnotationFindingService } from './fern-annotation-finding.service.js';
import { FernAnnotationRulesService } from './fern-annotation-rules.service.js';
import { FernClientRuleService } from './fern-client-rule.service.js';
import { FernCliTargetMapperService } from './fern-cli-target-mapper.service.js';
import { FernConfigFileReaderService } from './fern-config-file-reader.service.js';
import { FernConfigFragmentService } from './fern-config-fragment.service.js';
import { FernGeneratorMapperService } from './fern-generator-mapper.service.js';
import { FernOperationRuleService } from './fern-operation-rule.service.js';
import { FernPaginationRuleService } from './fern-pagination-rule.service.js';
import { FernSpecTransformService } from './fern-spec-transform.service.js';
import { FernProjectMapperService } from './fern-project-mapper.service.js';
import { FernProjectReaderService } from './fern-project-reader.service.js';
import { FernConfigImporter } from './fern.config-importer.js';
import { IgnoreFileService } from './ignore-file.service.js';
import { ImportedConfigMergeService } from './imported-config-merge.service.js';
import { ImportSpecGuessService } from './import-spec-guess.service.js';
import { OverlayTransformService } from './overlay-transform.service.js';
import { RootMergeTransformService } from './root-merge-transform.service.js';
import { SpecAnnotationConversionService } from './spec-annotation-conversion.service.js';

const { yamlSourceService } = createSourcePositionsModule();
const configModule = createConfigModule(yamlSourceService);
const specPointerService = new SpecPointerService();
const { specLoaderService, transformTargetService } = createOpenapiModule(
  yamlSourceService,
  new NodeRemoteDocumentFetcher(null),
);
const bootstrapModule = createBootstrapModule(
  specPointerService,
  configModule.editionService,
  new YamlEditService(),
  new ModelNamingService(),
);
const keyPathService = new KeyPathService();

/** A lister that reports no tracked files, so a glob in an ignore file keeps nothing. */
const noTrackedFiles: ITrackedFileLister = { list: () => Promise.resolve([]) };

/** The annotation engine over the Fern rules' target list. */
export const annotationEngine = new SpecAnnotationConversionService({
  annotatedNodeWalkService: new AnnotatedNodeWalkService(specPointerService),
  annotationRuleKeyService: new AnnotationRuleKeyService(keyPathService, annotationConfigTargets),
  annotationFragmentMergeService: new AnnotationFragmentMergeService(specPointerService),
  keyOwnershipRegistryService: configModule.keyOwnershipRegistryService,
  keyPathService,
  configTargets: annotationConfigTargets,
});

const fernAnnotationFindingService = new FernAnnotationFindingService();

/** The Fern rule table, built the way the composition root builds it. */
export const fernAnnotationRulesService = new FernAnnotationRulesService({
  findingService: fernAnnotationFindingService,
  paginationRuleService: new FernPaginationRuleService(),
  operationRuleService: new FernOperationRuleService(fernAnnotationFindingService),
  clientRuleService: new FernClientRuleService(fernAnnotationFindingService),
});

/** The collaborators of the Fern importer, wired as `migrate.module.ts` wires them. */
const fernCliTargetMapperService = new FernCliTargetMapperService();

export const fernImporterParts: IFernConfigImporterParts = {
  fernProjectReaderService: new FernProjectReaderService({
    yamlSourceService,
    fernConfigFileReaderService: new FernConfigFileReaderService(),
    fernProjectMapperService: new FernProjectMapperService(
      new FernGeneratorMapperService(fernCliTargetMapperService),
      fernCliTargetMapperService,
    ),
  }),
  fernConfigFragmentService: new FernConfigFragmentService(),
  annotationRules: fernAnnotationRulesService.rules,
  specAnnotationConversionService: annotationEngine,
  fernSpecTransformService: new FernSpecTransformService(
    yamlSourceService,
    new OverlayTransformService(
      transformTargetService,
      specPointerService,
      new RootMergeTransformService(),
    ),
    new RootMergeTransformService(),
  ),
  ignoreFileService: new IgnoreFileService(),
  importSpecGuessService: new ImportSpecGuessService({
    specLoaderService,
    bootstrapModule,
    isClientOptionNameFree: () => true,
    isModelNameFree: () => true,
    guessOrganizationName: (title) => title,
  }),
  importedConfigMergeService: new ImportedConfigMergeService(
    bootstrapModule.initYamlEmitterService,
    new YamlEditService(),
    yamlSourceService,
    keyPathService,
  ),
  trackedFileLister: noTrackedFiles,
};

/** The Fern importer. */
export const fernImporter = new FernConfigImporter(fernImporterParts);

/** The config validation a planned `stainlex.yml` must pass. */
export const { configLoaderService, configValidationService } = configModule;

/** A fresh collector over the catalogue. */
export function createCollector(): DiagnosticCollector {
  return new DiagnosticCollector(diagnosticCatalogue);
}

/** An import context with the user's choices unset. */
export function createContext(
  startDirectory: string,
  overrides: Partial<IImportContext> = {},
): IImportContext {
  return {
    startDirectory,
    apiName: null,
    targets: [],
    org: null,
    specOverrides: [],
    isDirtyAllowed: false,
    ...overrides,
  };
}
