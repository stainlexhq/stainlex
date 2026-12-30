import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createBootstrapModule } from '@stainlex/bootstrap';
import { createConfigModule, KeyPathService } from '@stainlex/config';
import {
  DiagnosticCollector,
  diagnosticCatalogue,
  DiagnosticSeverity,
} from '@stainlex/diagnostics';
import {
  createOpenapiModule,
  NodeRemoteDocumentFetcher,
  SpecPointerService,
} from '@stainlex/openapi';
import { ReleaseJsonService, ReleaseManifestService } from '@stainlex/release';
import { ModelNamingService } from '@stainlex/sdk-model';
import { createSourcePositionsModule, YamlEditService } from '@stainlex/source-positions';

import { annotationConfigTargets } from '../constants/annotation-config-targets.constant.js';
import { speakeasyAnnotationRules } from '../constants/speakeasy-annotation-rules.constant.js';
import type { IAnnotationRule } from '../interfaces/i-annotation-rule.js';
import type { ISpeakeasyAnnotationRun } from '../interfaces/i-speakeasy-annotation-run.js';
import type { IImportContext } from '../interfaces/i-import-context.js';
import type { IImportPlan } from '../interfaces/i-import-plan.js';
import { AnnotatedNodeWalkService } from './annotated-node-walk.service.js';
import { AnnotationFragmentMergeService } from './annotation-fragment-merge.service.js';
import { AnnotationRuleKeyService } from './annotation-rule-key.service.js';
import { IgnoreFileService } from './ignore-file.service.js';
import { ImportedConfigMergeService } from './imported-config-merge.service.js';
import { ImportSpecGuessService } from './import-spec-guess.service.js';
import { OverlayTransformService } from './overlay-transform.service.js';
import { RootMergeTransformService } from './root-merge-transform.service.js';
import { SpeakeasyFindingService } from './speakeasy-finding.service.js';
import { SpeakeasyGenMappingService } from './speakeasy-gen-mapping.service.js';
import { SpeakeasyImportFilesService } from './speakeasy-import-files.service.js';
import { SpeakeasyImportChecklistService } from './speakeasy-import-checklist.service.js';
import { SpeakeasyOverlayService } from './speakeasy-overlay.service.js';
import { SpeakeasyProjectReaderService } from './speakeasy-project-reader.service.js';
import { SpeakeasyTargetSelectionService } from './speakeasy-target-selection.service.js';
import { SpeakeasyWorkflowMappingService } from './speakeasy-workflow-mapping.service.js';
import { SpeakeasySpecPrepareService } from './speakeasy-spec-prepare.service.js';
import { SpecAnnotationConversionService } from './spec-annotation-conversion.service.js';
import { SpeakeasyConfigImporter } from './speakeasy.config-importer.js';

const { yamlSourceService } = createSourcePositionsModule();
const configModule = createConfigModule(yamlSourceService);
const specPointerService = new SpecPointerService();
const bootstrapModule = createBootstrapModule(
  specPointerService,
  configModule.editionService,
  new YamlEditService(),
  new ModelNamingService(),
);
const { specLoaderService, transformTargetService } = createOpenapiModule(
  yamlSourceService,
  new NodeRemoteDocumentFetcher(null),
);
const findingService = new SpeakeasyFindingService();
const referenceRoot = fileURLToPath(new URL('../../../../test/reference/', import.meta.url));

/** The pinned mistral `.speakeasy/` files, fetched by `pnpm reference:fetch mistral-client-python-speakeasy-b53a00c8`. */
export const mistralPinDirectory = join(
  referenceRoot,
  '.cache',
  'mistral-client-python-speakeasy-b53a00c8-source',
);

/** The importer, built over the real services, with the given tracked files and annotation rules. */
export function createSpeakeasyImporter(
  trackedFiles: readonly string[] = [],
  annotationRules: readonly IAnnotationRule[] = speakeasyAnnotationRules,
): SpeakeasyConfigImporter {
  return new SpeakeasyConfigImporter({
    speakeasyProjectReaderService: new SpeakeasyProjectReaderService(yamlSourceService),
    speakeasyTargetSelectionService: new SpeakeasyTargetSelectionService(findingService),
    speakeasyWorkflowMappingService: new SpeakeasyWorkflowMappingService(findingService),
    speakeasyGenMappingService: new SpeakeasyGenMappingService(findingService),
    speakeasyOverlayService: new SpeakeasyOverlayService(
      yamlSourceService,
      new OverlayTransformService(
        transformTargetService,
        specPointerService,
        new RootMergeTransformService(),
      ),
      findingService,
    ),
    speakeasyImportChecklistService: new SpeakeasyImportChecklistService(),
    speakeasyFindingService: findingService,
    ignoreFileService: new IgnoreFileService(),
    importSpecGuessService: new ImportSpecGuessService({
      specLoaderService,
      bootstrapModule,
      isClientOptionNameFree: () => true,
      isModelNameFree: () => true,
      guessOrganizationName: (title) => title,
    }),
    specAnnotationConversionService: new SpecAnnotationConversionService({
      annotatedNodeWalkService: new AnnotatedNodeWalkService(specPointerService),
      annotationFragmentMergeService: new AnnotationFragmentMergeService(specPointerService),
      annotationRuleKeyService: new AnnotationRuleKeyService(
        new KeyPathService(),
        annotationConfigTargets,
      ),
      keyOwnershipRegistryService: configModule.keyOwnershipRegistryService,
      keyPathService: new KeyPathService(),
      configTargets: annotationConfigTargets,
    }),
    speakeasySpecPrepareService: new SpeakeasySpecPrepareService(),
    importedConfigMergeService: new ImportedConfigMergeService(
      bootstrapModule.initYamlEmitterService,
      new YamlEditService(),
      yamlSourceService,
      new KeyPathService(),
    ),
    speakeasyImportFilesService: new SpeakeasyImportFilesService(
      new ReleaseManifestService(new ReleaseJsonService()),
      findingService,
    ),
    annotationRules,
    listTrackedFiles: () => Promise.resolve(trackedFiles),
  });
}

/** A fresh collector over the catalogue. */
export function createCollector(): DiagnosticCollector {
  return new DiagnosticCollector(diagnosticCatalogue);
}

/** The choices a plain `init` makes: nothing passed. */
export const noChoices = (startDirectory: string): IImportContext => ({
  startDirectory,
  apiName: null,
  targets: [],
  org: null,
  specOverrides: [],
  isDirtyAllowed: false,
});

/** Makes a temporary project directory holding the files, each at a path relative to it. */
export function writeProject(files: ReadonlyMap<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'stainlex-speakeasy-'));
  for (const [path, text] of files) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

/** Deletes a project directory made by {@link writeProject}. */
export function removeProject(root: string): void {
  rmSync(root, { recursive: true, force: true });
}

/** One of the pinned mistral `.speakeasy/` files, as the project path it came from. */
export function readMistralPin(name: string): string {
  return readFileSync(join(mistralPinDirectory, '.speakeasy', name), 'utf8');
}

/** Loads a planned `stainlex.yml` through the config loader and validator; the Error and Fatal messages. */
export function listConfigProblems(plan: IImportPlan): readonly string[] {
  const collector = createCollector();
  const document = configModule.configLoaderService.loadBytes(
    plan.configPath,
    new TextEncoder().encode(plan.configText ?? ''),
    collector,
  );
  configModule.configValidationService.validate(document, collector);
  return collector
    .list()
    .filter(
      ({ severity }) =>
        severity === DiagnosticSeverity.error || severity === DiagnosticSeverity.fatal,
    )
    .map(({ message }) => message);
}

/** The annotation engine over the full target list, as the importer builds it. */
const annotationEngine = new SpecAnnotationConversionService({
  annotatedNodeWalkService: new AnnotatedNodeWalkService(specPointerService),
  annotationFragmentMergeService: new AnnotationFragmentMergeService(specPointerService),
  annotationRuleKeyService: new AnnotationRuleKeyService(
    new KeyPathService(),
    annotationConfigTargets,
  ),
  keyOwnershipRegistryService: configModule.keyOwnershipRegistryService,
  keyPathService: new KeyPathService(),
  configTargets: annotationConfigTargets,
});

/**
 * Loads a spec from `test/fixtures/import/speakeasy/annotations/` and converts its `x-speakeasy-*`
 * annotations, as the importer does.
 */
export async function convertAnnotationFixture(name: string): Promise<ISpeakeasyAnnotationRun> {
  const collector = createCollector();
  const path = fileURLToPath(
    new URL(`../../../../test/fixtures/import/speakeasy/annotations/${name}`, import.meta.url),
  );
  const spec = await new ImportSpecGuessService({
    specLoaderService,
    bootstrapModule,
    isClientOptionNameFree: (): boolean => true,
    isModelNameFree: (): boolean => true,
    guessOrganizationName: (title: string): string => title,
  }).load(path, [], collector);
  if (spec === null) {
    throw new Error(`the fixture ${name} did not load`);
  }
  const fragments = annotationEngine.convert(
    {
      document: new SpeakeasySpecPrepareService().prepare(spec.bundledDocument),
      positions: spec.positions,
      rules: speakeasyAnnotationRules,
    },
    collector,
  );
  return { fragments, findings: collector.list() };
}
