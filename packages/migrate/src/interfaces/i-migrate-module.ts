import type { IReviewRequestHost } from '@stainlex/repo';

import type { IConfigImporter } from '../ports/config-importer.port.js';
import type { AdoptionDatePairingService } from '../services/adoption-date-pairing.service.js';
import type { AdoptionDriftService } from '../services/adoption-drift.service.js';
import type { AdoptionInputPinningService } from '../services/adoption-input-pinning.service.js';
import type { AdoptionInvariantService } from '../services/adoption-invariant.service.js';
import type { AdoptionLayoutService } from '../services/adoption-layout.service.js';
import type { AdoptionPreconditionService } from '../services/adoption-precondition.service.js';
import type { AdoptionReportService } from '../services/adoption-report.service.js';
import type { AdoptionReleaseStateService } from '../services/adoption-release-state.service.js';
import type { AdoptionWorkflowScanService } from '../services/adoption-workflow-scan.service.js';
import type { AdoptionWorkspaceService } from '../services/adoption-workspace.service.js';
import type { ExportCheckService } from '../services/export-check.service.js';
import type { MigrationClassificationService } from '../services/migration-classification.service.js';
import type { MigrationReportService } from '../services/migration-report.service.js';
import type { MigrationRewriteService } from '../services/migration-rewrite.service.js';
import type { ParityRunnerService } from '../services/parity-runner.service.js';
import type { IAdoptionForgeSteps } from './i-adoption-forge-steps.js';
import type { IImportServices } from './i-import-services.js';

/**
 * The services the migrate package wires up, handed to the composition root.
 */
export interface IMigrateModule extends IImportServices {
  /** Finds rung 4's one config-repo commit, which `adopt` measures as the candidate without the flags. */
  adoptionDatePairingService: AdoptionDatePairingService;
  /** Pins the spec and config of a Stainless repo being adopted (`adopt` precondition 3, the ladder). */
  adoptionInputPinningService: AdoptionInputPinningService;
  /** Detects the layout of a Stainless repo being adopted (`adopt` step 0). */
  adoptionLayoutService: AdoptionLayoutService;
  /** Checks the preconditions of a Stainless repo being adopted (`adopt` step 1). */
  adoptionPreconditionService: AdoptionPreconditionService;
  /** Reads the release state and warns about stale release PRs of a repo being adopted (`adopt` step 7). */
  adoptionReleaseStateService: AdoptionReleaseStateService;
  /** Finds hosted Stainless names in the custom workflows of a repo being adopted (`adopt` step 8). */
  adoptionWorkflowScanService: AdoptionWorkflowScanService;
  /** Classifies the drift D = diff(G0, T1), with parity checks 1�3 for internal drift (`adopt` step 4). */
  adoptionDriftService: AdoptionDriftService;
  /** Checks that N1 moved by exactly D and custom code is unchanged (`adopt` step 6). */
  adoptionInvariantService: AdoptionInvariantService;
  /** Builds and renders the adoption report (M7 appendix �C). */
  adoptionReportService: AdoptionReportService;
  /**
   * Builds the steps that reach a forge, for one forge: step 5's conflict review, `--push` (step 9)
   * and the rollback after it.
   *
   * @param host - the forge the conflict review and the adoption PR are opened on.
   * @returns the three services.
   */
  createAdoptionForgeSteps: (host: IReviewRequestHost) => IAdoptionForgeSteps;
  /** Makes `adopt`'s scratch clone, writes T1 into it and deletes it (`adopt` steps 3 and the rollback). */
  adoptionWorkspaceService: AdoptionWorkspaceService;
  /**
   * The registered config importers, one per import source (M19 design §4.1). Empty until the
   * adapters land (tasks 1515–1521); a new source is one line in `migrate.module.ts`.
   */
  configImporters: readonly IConfigImporter[];
  /** Checks a Stainless export for the items a file or a git ref can show (`--check-export`). */
  exportCheckService: ExportCheckService;
  /** Gives every config key and spec extension one status and its owning feature. */
  migrationClassificationService: MigrationClassificationService;
  /** Assembles the migration report and writes it as Markdown. */
  migrationReportService: MigrationReportService;
  /** Applies `migrate --write`'s two opt-in rewrites to the config's text. */
  migrationRewriteService: MigrationRewriteService;
  /** Runs parity checks 1–3: a fixture's run, and `adopt`'s `IParityCheck` (M7 task 631). */
  parityRunnerService: ParityRunnerService;
}
