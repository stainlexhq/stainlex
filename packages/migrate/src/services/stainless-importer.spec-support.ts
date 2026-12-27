import { StainlessFileScanService } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { GitRepositoryService } from '@stainlex/repo';
import { YamlEditService, YamlSourceService } from '@stainlex/source-positions';

import type { IImportPlan } from '../interfaces/i-import-plan.js';
import { gitExecutable, SpawnProcessRunner } from './git-process-runner.spec-support.js';
import { ImportFileMoverService } from './import-file-mover.service.js';
import { ImportPlanApplyService } from './import-plan-apply.service.js';
import { MigrationRewriteService } from './migration-rewrite.service.js';
import { NewTargetSetupService } from './new-target-setup.service.js';
import { StainlessConfigDerivationService } from './stainless-config-derivation.service.js';
import { StainlessImportChecklistService } from './stainless-import-checklist.service.js';
import { StainlessImportSourceService } from './stainless-import-source.service.js';
import { StainlessWorkspaceRewriteService } from './stainless-workspace-rewrite.service.js';
import { StainlessConfigImporter } from './stainless.config-importer.js';
import { PosixUndoShell } from './posix.undo-shell.js';
import { WorkingTreeGuardService } from './working-tree-guard.service.js';

/** The git service the specs' importer and apply step run through, with the real git. */
export const specGitRepositoryService = new GitRepositoryService(
  new SpawnProcessRunner(),
  gitExecutable,
);

const stainlessFileScanService = new StainlessFileScanService();

const newTargetSetupService = new NewTargetSetupService(
  new YamlSourceService(),
  new YamlEditService(),
);

/** The Stainless importer, wired as `migrate.module.ts` wires it. */
export const stainlessImporter = new StainlessConfigImporter({
  stainlessFileScanService,
  stainlessImportSourceService: new StainlessImportSourceService(
    stainlessFileScanService,
    specGitRepositoryService,
  ),
  stainlessConfigDerivationService: new StainlessConfigDerivationService(
    new MigrationRewriteService(new YamlEditService()),
    stainlessFileScanService,
    newTargetSetupService,
  ),
  newTargetSetupService,
  stainlessWorkspaceRewriteService: new StainlessWorkspaceRewriteService(newTargetSetupService),
  stainlessImportChecklistService: new StainlessImportChecklistService(specGitRepositoryService),
});

/** The guarded apply step, as `migrate.module.ts` wires it. */
export const importPlanApplyService = new ImportPlanApplyService(
  new WorkingTreeGuardService(specGitRepositoryService),
  new ImportFileMoverService(specGitRepositoryService, new PosixUndoShell()),
);

/** One import's plan and the findings it raised. */
export interface IPlannedImport {
  plan: IImportPlan;
  collector: DiagnosticCollector;
}

/**
 * Detects and plans the Stainless import of a directory, as `init` does.
 *
 * @param startDirectory - the directory.
 * @returns the plan and its findings.
 */
export async function planStainlessImport(startDirectory: string): Promise<IPlannedImport> {
  const match = stainlessImporter.detect({ startDirectory });
  if (match === null) {
    throw new Error(`No Stainless source was detected in ${startDirectory}.`);
  }
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const plan = await stainlessImporter.plan(
    match,
    {
      startDirectory,
      apiName: null,
      targets: [],
      org: null,
      specOverrides: [],
      isDirtyAllowed: false,
    },
    collector,
  );
  return { plan, collector };
}

/**
 * Plans and applies the Stainless import of a directory, as `init` does.
 *
 * @param startDirectory - the directory.
 * @returns the plan and its findings.
 */
export async function applyStainlessImport(startDirectory: string): Promise<IPlannedImport> {
  const planned = await planStainlessImport(startDirectory);
  await importPlanApplyService.apply({
    startDirectory,
    plan: planned.plan,
    isDirtyAllowed: false,
    collector: planned.collector,
  });
  return planned;
}
