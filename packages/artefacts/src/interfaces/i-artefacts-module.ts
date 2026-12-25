import type { MethodCallRenderService } from '@stainlex/writer-kit';

import type { BreakingChangeWorkflowService } from '../services/breaking-change-workflow.service.js';
import type { LicenseFileService } from '../services/license-file.service.js';
import type { ApiMdFileService } from '../services/api-md-file.service.js';
import type { MigrationFileService } from '../services/migration-file.service.js';
import type { MockSpecFileService } from '../services/mock-spec-file.service.js';
import type { OrganisationFilesService } from '../services/organisation-files.service.js';
import type { ReadmeFileService } from '../services/readme-file.service.js';
import type { StatsFileService } from '../services/stats-file.service.js';

/**
 * The services the artefacts package wires up, handed to the composition root.
 */
export interface IArtefactsModule {
  /** Writes the SDK's `detect-breaking-changes` workflow and script (F41). */
  breakingChangeWorkflowService: BreakingChangeWorkflowService;
  /** Writes the SDK's `LICENSE` from `settings.license`. */
  licenseFileService: LicenseFileService;
  /** Writes the SDK's `api.md`. */
  apiMdFileService: ApiMdFileService;
  /** Writes the SDK's `MIGRATION.md` from `node_migration`. */
  migrationFileService: MigrationFileService;
  /** Writes `scripts/mock-spec.json`, the spec the SDK's mock server serves. */
  mockSpecFileService: MockSpecFileService;
  /** Writes the SDK's `CONTRIBUTING.md`, `SECURITY.md` and `CODEOWNERS`. */
  organisationFilesService: OrganisationFilesService;
  /** Renders a config's example request as a call against the generated SDK. */
  methodCallRenderService: MethodCallRenderService;
  /** Writes the SDK's `README.md`. */
  readmeFileService: ReadmeFileService;
  /** Writes the SDK's `.stats.yml`. */
  statsFileService: StatsFileService;
}
