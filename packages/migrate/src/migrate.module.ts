import { KeyPathService, type IConfigModule, StainlessFileScanService } from '@stainlex/config';
import {
  DiagnosticCollector,
  diagnosticCatalogue,
  FailOnPolicyService,
} from '@stainlex/diagnostics';
import {
  ExtraFilesUpdaterService,
  ImplicitVersionFilesService,
  ReleaseConfigService,
  ReleaseJsonService,
  ReleaseManifestService,
} from '@stainlex/release';
import type { GitRepositoryService } from '@stainlex/repo';
import { extensionCatalogue, honouredExtensions } from '@stainlex/sdk-model';
import { YamlEditService, YamlSourceService } from '@stainlex/source-positions';
import {
  BaselineCompileCheckService,
  GoSurfaceReader,
  type ISurfaceReader,
  PythonSurfaceReader,
  SurfaceDiffService,
  TypeScriptSurfaceReader,
} from '@stainlex/surface';
import type { IClock } from '@stainlex/writer-kit';

import { createAdoptionSteps } from './adoption.wiring.js';
import { createConfigImporters } from './importer.wiring.js';
import { honouredLocalKeys } from './constants/honoured-local-keys.constant.js';
import { migrationRenames } from './constants/migration-renames.constant.js';
import { paritySuites } from './constants/parity-runner.constant.js';
import type { IExportCheckParts } from './interfaces/i-export-check-parts.js';
import type { IMigrateModule } from './interfaces/i-migrate-module.js';
import type { IImportServices } from './interfaces/i-import-services.js';
import type { IParityModuleParts } from './interfaces/i-parity-module-parts.js';
import { AdoptionDatePairingService } from './services/adoption-date-pairing.service.js';
import { AdoptionInputPinningService } from './services/adoption-input-pinning.service.js';
import { AdoptionLayoutService } from './services/adoption-layout.service.js';
import { AdoptionPreconditionService } from './services/adoption-precondition.service.js';
import { AdoptionReleaseStateService } from './services/adoption-release-state.service.js';
import { AdoptionReleasePathService } from './services/adoption-release-path.service.js';
import { AdoptionWorkflowScanService } from './services/adoption-workflow-scan.service.js';
import { AdoptionWorkspaceService } from './services/adoption-workspace.service.js';
import { ExportCheckService } from './services/export-check.service.js';
import { ImportDetectionService } from './services/import-detection.service.js';
import { ImportFileMoverService } from './services/import-file-mover.service.js';
import { ImportPlanApplyService } from './services/import-plan-apply.service.js';
import { MigrationClassificationService } from './services/migration-classification.service.js';
import { MigrationReportService } from './services/migration-report.service.js';
import { MigrationRewriteService } from './services/migration-rewrite.service.js';
import { StainlessConfigDerivationService } from './services/stainless-config-derivation.service.js';
import { StainlessImportChecklistService } from './services/stainless-import-checklist.service.js';
import { StainlessImportSourceService } from './services/stainless-import-source.service.js';
import { StainlessWorkspaceRewriteService } from './services/stainless-workspace-rewrite.service.js';
import type { IConfigImporter } from './ports/config-importer.port.js';
import { StainlessConfigImporter } from './services/stainless.config-importer.js';
import { ParityRunnerService } from './services/parity-runner.service.js';
import { WireComparisonService } from './services/wire-comparison.service.js';
import { WireRecordingService } from './services/wire-recording.service.js';
import { WorkingTreeGuardService } from './services/working-tree-guard.service.js';

/**
 * Wires the migrate package: constructs its services and hands them to the composition root.
 *
 * @param configModule - the config package's services, whose key-ownership registry and edition
 *   service, and honoured-key judgement the classification reuses.
 * @param exportCheckParts - the file system and git services `migrate --check-export` reads an
 *   export through.
 * @param clock - the only source of time, which `adopt`'s release-state step ages release PRs by.
 * @param parityParts - the process runner, toolchain, mock server and limits the parity runner's
 *   readers, compile check and wire recorder run through.
 * @returns the package's services.
 * @remarks
 * There is no dependency-injection framework. The composition root in `packages/core` calls this
 * once.
 */
export function createMigrateModule(
  configModule: IConfigModule,
  exportCheckParts: IExportCheckParts,
  clock: IClock,
  parityParts: IParityModuleParts,
): IMigrateModule {
  const { gitRepositoryService } = exportCheckParts;
  const adoptionDatePairingService = new AdoptionDatePairingService({ gitRepositoryService });
  const releaseJsonService = new ReleaseJsonService();
  const yamlSourceService = new YamlSourceService();
  const adoptionReleasePathService = createReleasePathService(exportCheckParts);
  const adoptionWorkspaceService = new AdoptionWorkspaceService({
    gitRepositoryService,
    adoptionReleasePathService,
  });
  const readers = createSurfaceReaders(parityParts);
  const parityRunnerService = createParityRunnerService(exportCheckParts, parityParts, readers);
  const migrationReportService = new MigrationReportService(new FailOnPolicyService());
  return {
    adoptionDatePairingService,
    adoptionInputPinningService: new AdoptionInputPinningService({ adoptionDatePairingService }),
    adoptionLayoutService: new AdoptionLayoutService({ gitRepositoryService }),
    adoptionPreconditionService: new AdoptionPreconditionService({ gitRepositoryService }),
    adoptionReleaseStateService: new AdoptionReleaseStateService({
      gitRepositoryService,
      releaseManifestService: new ReleaseManifestService(releaseJsonService),
      releaseConfigService: new ReleaseConfigService(releaseJsonService, yamlSourceService),
      clock,
    }),
    adoptionWorkflowScanService: new AdoptionWorkflowScanService({ gitRepositoryService }),
    adoptionWorkspaceService,
    ...createImportServices(gitRepositoryService, yamlSourceService),
    ...createAdoptionSteps(
      {
        gitRepositoryService,
        gitBranchService: exportCheckParts.gitBranchService,
        adoptionReleasePathService,
        adoptionWorkspaceService,
        readers,
        parityCheck: parityRunnerService,
        processRunner: parityParts.processRunner,
        toolchain: parityParts.toolchain,
      },
      migrationReportService,
    ),
    exportCheckService: new ExportCheckService(exportCheckParts),
    migrationClassificationService: new MigrationClassificationService(
      {
        keyOwnershipRegistryService: configModule.keyOwnershipRegistryService,
        unhonouredKeyReportService: configModule.unhonouredKeyReportService,
        editionService: configModule.editionService,
      },
      new KeyPathService(),
      { honouredLocalKeys, renames: migrationRenames, extensionCatalogue, honouredExtensions },
    ),
    migrationReportService,
    migrationRewriteService: new MigrationRewriteService(new YamlEditService()),
    parityRunnerService,
  };
}

/**
 * Wires the writer of `adopt`'s release-managed paths with the release package's readers: it writes
 * the manifest version into T1 (step 3) and into both sides of the drift (step 4).
 *
 * @param exportCheckParts - the git service N0's release files are read through.
 * @returns the service.
 */
function createReleasePathService(exportCheckParts: IExportCheckParts): AdoptionReleasePathService {
  const json = new ReleaseJsonService();
  const yamlSourceService = new YamlSourceService();
  const extraFilesUpdaterService = new ExtraFilesUpdaterService(json, yamlSourceService);
  return new AdoptionReleasePathService({
    gitRepositoryService: exportCheckParts.gitRepositoryService,
    releaseManifestService: new ReleaseManifestService(json),
    releaseConfigService: new ReleaseConfigService(json, yamlSourceService),
    extraFilesUpdaterService,
    implicitVersionFilesService: new ImplicitVersionFilesService(json, extraFilesUpdaterService),
    createCollector: () => new DiagnosticCollector(diagnosticCatalogue),
  });
}

/**
 * Builds the TypeScript, Python and Go surface readers, which the parity runner and the drift's
 * surface step share.
 *
 * @param parityParts - the process runner and toolchain the Python and Go readers run through.
 * @returns the readers.
 */
function createSurfaceReaders(parityParts: IParityModuleParts): readonly ISurfaceReader[] {
  const { processRunner, toolchain } = parityParts;
  return [
    new TypeScriptSurfaceReader(),
    new PythonSurfaceReader(toolchain, processRunner),
    new GoSurfaceReader(toolchain, processRunner),
  ];
}

/**
 * Wires the parity runner (M7 task 631): the compile check, the TypeScript, Python and Go readers,
 * the surface diff and the wire services, all running through the composition root's runner and
 * toolchain, with the Python and Go suites.
 *
 * @param exportCheckParts - the git service the baseline ref is resolved and written through.
 * @param parityParts - the process runner, toolchain, mock server and limits.
 * @param readers - the surface readers.
 * @returns the service.
 */
function createParityRunnerService(
  exportCheckParts: IExportCheckParts,
  parityParts: IParityModuleParts,
  readers: readonly ISurfaceReader[],
): ParityRunnerService {
  const { gitRepositoryService } = exportCheckParts;
  const { processRunner, toolchain, mockServer, limits, inheritedPythonPath, checkEnvironments } =
    parityParts;
  return new ParityRunnerService({
    gitRepositoryService,
    baselineCompileCheckService: new BaselineCompileCheckService(
      gitRepositoryService,
      processRunner,
      toolchain,
      limits,
    ),
    readers,
    surfaceDiffService: new SurfaceDiffService(),
    wireRecordingService: new WireRecordingService(processRunner, toolchain, mockServer, limits),
    wireComparisonService: new WireComparisonService(),
    checkEnvironments,
    suites: paritySuites,
    processRunner,
    toolchain,
    limits,
    inheritedPythonPath,
  });
}

/**
 * Wires the importer framework (M19 design §4): the registered importers, the detection over them,
 * and the guarded apply step.
 *
 * @param gitRepositoryService - the git service the working-tree guard, the file mover and the
 *   Stainless checklist run through.
 * @param yamlSourceService - parses the files the importers read.
 * @returns the services.
 * @remarks A new import source is one line in `createConfigImporters`.
 */
function createImportServices(
  gitRepositoryService: GitRepositoryService,
  yamlSourceService: YamlSourceService,
): IImportServices {
  const configImporters: readonly IConfigImporter[] = [
    new StainlessConfigImporter({
      stainlessImportSourceService: new StainlessImportSourceService(
        new StainlessFileScanService(),
      ),
      stainlessConfigDerivationService: new StainlessConfigDerivationService(
        new MigrationRewriteService(new YamlEditService()),
      ),
      stainlessWorkspaceRewriteService: new StainlessWorkspaceRewriteService(),
      stainlessImportChecklistService: new StainlessImportChecklistService(gitRepositoryService),
    }),
    ...createConfigImporters(yamlSourceService),
  ];
  return {
    configImporters,
    importDetectionService: new ImportDetectionService(configImporters),
    importPlanApplyService: new ImportPlanApplyService(
      new WorkingTreeGuardService(gitRepositoryService),
      new ImportFileMoverService(gitRepositoryService),
    ),
  };
}
