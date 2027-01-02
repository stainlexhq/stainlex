import { FailOnPolicyService } from '@stainlex/diagnostics';
import {
  ConflictResolutionService,
  ConflictReviewService,
  CustomCodeInvariantService,
  type IReviewRequestHost,
  MergeChainService,
  mergeGrammarSources,
} from '@stainlex/repo';
import {
  BreakingClassifierService,
  GoCompatibilityRules,
  PythonCompatibilityRules,
  SurfaceDiffService,
  TypeScriptCompatibilityRules,
} from '@stainlex/surface';

import type { IAdoptionForgeSteps } from './interfaces/i-adoption-forge-steps.js';
import type { IAdoptionWiringParts } from './interfaces/i-adoption-wiring-parts.js';
import type { IMigrateModule } from './interfaces/i-migrate-module.js';
import { AcceptedDriftService } from './services/accepted-drift.service.js';
import { AdoptionDriftService } from './services/adoption-drift.service.js';
import { AdoptionIntegrationService } from './services/adoption-integration.service.js';
import { AdoptionInvariantService } from './services/adoption-invariant.service.js';
import { AdoptionPushService } from './services/adoption-push.service.js';
import { AdoptionReportService } from './services/adoption-report.service.js';
import { AdoptionRollbackService } from './services/adoption-rollback.service.js';
import type { MigrationReportService } from './services/migration-report.service.js';

/**
 * Wires `stainlex adopt`'s steps 4 to 9 (M7 design §3.3, task 628-W): the drift classification on
 * the parity check, the invariant and the report, and a factory for the steps that reach a forge.
 *
 * @param parts - git, the release path writer, the scratch clone, the readers, the parity check
 *   and the AST merge's runner and toolchain.
 * @param migrationReportService - the migration report, whose findings and verdict the adoption
 *   report reuses.
 * @returns the steps.
 * @remarks
 * The forge is chosen per run (`adopt --push` names it), so step 5, `--push` and the rollback are
 * built by `createAdoptionForgeSteps` for the forge given, as `build --integrate` builds its chain
 * for the review host a request carries.
 */
export function createAdoptionSteps(
  parts: IAdoptionWiringParts,
  migrationReportService: MigrationReportService,
): Pick<
  IMigrateModule,
  | 'adoptionDriftService'
  | 'adoptionInvariantService'
  | 'adoptionReportService'
  | 'createAdoptionForgeSteps'
> {
  const { gitRepositoryService } = parts;
  const conflictResolutionService = new ConflictResolutionService(
    mergeGrammarSources,
    parts.toolchain,
    parts.processRunner,
  );
  return {
    adoptionDriftService: new AdoptionDriftService({
      gitRepositoryService,
      adoptionReleasePathService: parts.adoptionReleasePathService,
      readers: parts.readers,
      acceptedDriftService: createAcceptedDriftService(),
      parityCheck: parts.parityCheck,
    }),
    adoptionInvariantService: new AdoptionInvariantService({
      gitRepositoryService,
      customCodeInvariantService: new CustomCodeInvariantService(gitRepositoryService),
    }),
    adoptionReportService: new AdoptionReportService(migrationReportService),
    createAdoptionForgeSteps: (host) => createForgeSteps(parts, conflictResolutionService, host),
  };
}

/**
 * Builds the judge of the differences between two public surfaces, on the compatibility rules that
 * `diff --breaking` uses.
 *
 * @returns the judge.
 */
export function createAcceptedDriftService(): AcceptedDriftService {
  return new AcceptedDriftService(
    new BreakingClassifierService(new SurfaceDiffService(), [
      new TypeScriptCompatibilityRules(),
      new PythonCompatibilityRules(),
      new GoCompatibilityRules(),
    ]),
  );
}

/**
 * Builds step 5, `--push` and the rollback for one forge.
 *
 * @param parts - git, the branches and the scratch clone.
 * @param conflictResolutionService - the AST merge, shared across forges.
 * @param host - the forge the conflict review and the adoption PR are opened on.
 * @returns the three services.
 */
function createForgeSteps(
  parts: IAdoptionWiringParts,
  conflictResolutionService: ConflictResolutionService,
  host: IReviewRequestHost,
): IAdoptionForgeSteps {
  const { gitRepositoryService, gitBranchService } = parts;
  return {
    adoptionIntegrationService: new AdoptionIntegrationService({
      gitRepositoryService,
      gitBranchService,
      mergeChainService: new MergeChainService(gitRepositoryService),
      conflictResolutionService,
      conflictReviewService: new ConflictReviewService(
        gitRepositoryService,
        gitBranchService,
        host,
      ),
    }),
    adoptionPushService: new AdoptionPushService({
      gitRepositoryService,
      gitBranchService,
      reviewRequestHost: host,
      failOnPolicyService: new FailOnPolicyService(),
    }),
    adoptionRollbackService: new AdoptionRollbackService({
      adoptionWorkspaceService: parts.adoptionWorkspaceService,
      gitRepositoryService,
      gitBranchService,
      reviewRequestHost: host,
    }),
  };
}
