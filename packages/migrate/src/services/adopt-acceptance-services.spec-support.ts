import { createConfigModule } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import {
  ChangelogWriterService,
  ConventionalCommitService,
  ExtraFilesUpdaterService,
  ImplicitVersionFilesService,
  ReleaseConfigService,
  ReleaseJsonService,
  ReleaseManifestService,
  ReleasePullRequestService,
  ReleaseTitleService,
  VersionRulesService,
} from '@stainlex/release';
import {
  GitBranchService,
  GitCommitReaderService,
  GitRepositoryService,
  type IReviewRequestHost,
} from '@stainlex/repo';
import { createSourcePositionsModule, YamlSourceService } from '@stainlex/source-positions';
import { GoSurfaceReader } from '@stainlex/surface';
import {
  type IChildProcessOutcome,
  type IChildProcessRequest,
  type IClock,
  NodeFileSystem,
} from '@stainlex/writer-kit';

import type { IMigrateModule } from '../interfaces/i-migrate-module.js';
import { createAcceptedDriftService } from '../adoption.wiring.js';
import { createMigrateModule } from '../migrate.module.js';
import { AdoptionDriftService } from './adoption-drift.service.js';
import type { AdoptionIntegrationService } from './adoption-integration.service.js';
import type { AdoptionInvariantService } from './adoption-invariant.service.js';
import type { AdoptionPushService } from './adoption-push.service.js';
import { AdoptionReleasePathService } from './adoption-release-path.service.js';
import type { AdoptionReportService } from './adoption-report.service.js';
import type { AdoptionRollbackService } from './adoption-rollback.service.js';
import { gitExecutable, SpawnProcessRunner } from './git-process-runner.spec-support.js';
import { ParityRunnerService } from './parity-runner.service.js';
import {
  createParityModuleParts,
  createParityRunnerParts,
  offlineGoSuite,
} from './parity-runner.spec-support.js';
import { InheritingProcessRunner, InstalledWireToolchain } from './wire-recording.spec-support.js';

/** Runs git as the spawn runner does, and records every argument list. */
export class RecordingGitRunner extends SpawnProcessRunner {
  /** Every git argument list, in order. */
  readonly calls: Array<readonly string[]> = [];

  override run(request: IChildProcessRequest): Promise<IChildProcessOutcome> {
    this.calls.push(request.args);
    return super.run(request);
  }
}

/** A clock fixed at one instant, the only time the release-state step ages PRs by (P3). */
export class FixedClock implements IClock {
  /**
   * @param instant - the time every call returns.
   */
  constructor(private readonly instant: Date) {}

  now(): Date {
    return this.instant;
  }
}

/** Every service the acceptance composes `adopt`'s steps 0 to 9 from, in the scratch clone. */
export interface IAcceptanceServices {
  /** Steps 0 to 3 and 7–8, as the composition root wires them. */
  migrateModule: IMigrateModule;
  /** Step 4, with the real parity runner on Go's offline suite. */
  adoptionDriftService: AdoptionDriftService;
  /** Step 5. */
  adoptionIntegrationService: AdoptionIntegrationService;
  /** Step 6. */
  adoptionInvariantService: AdoptionInvariantService;
  /** Step 9, `--push`. */
  adoptionPushService: AdoptionPushService;
  /** Appendix §C's three rollback paths. */
  adoptionRollbackService: AdoptionRollbackService;
  /** The Markdown and JSON reports. */
  adoptionReportService: AdoptionReportService;
  /** F38's release PR, which acceptance 4 plans after adoption. */
  releasePullRequestService: ReleasePullRequestService;
  /** Lists the commits a release covers. */
  conventionalCommitService: ConventionalCommitService;
  /** Reads the release files. */
  releaseManifestService: ReleaseManifestService;
  /** Reads `release-please-config.json`. */
  releaseConfigService: ReleaseConfigService;
  /** Every git read and write, through the recording runner. */
  gitRepositoryService: GitRepositoryService;
  /** The git runner every service shares, which records each argument list. */
  gitRunner: RecordingGitRunner;
}

/**
 * Builds the release-managed path writer over the real release services.
 *
 * @param gitRepositoryService - the git service it reads N0's release files through.
 * @returns the writer.
 */
function createReleasePathService(
  gitRepositoryService: GitRepositoryService,
): AdoptionReleasePathService {
  const json = new ReleaseJsonService();
  const yamlSourceService = new YamlSourceService();
  return new AdoptionReleasePathService({
    gitRepositoryService,
    releaseManifestService: new ReleaseManifestService(json),
    releaseConfigService: new ReleaseConfigService(json, yamlSourceService),
    extraFilesUpdaterService: new ExtraFilesUpdaterService(json, yamlSourceService),
    implicitVersionFilesService: new ImplicitVersionFilesService(
      json,
      new ExtraFilesUpdaterService(json, yamlSourceService),
    ),
    createCollector: () => new DiagnosticCollector(diagnosticCatalogue),
  });
}

/**
 * Builds step 4 over the shared git service: the drift with the real `IParityCheck` (M7 task 631)
 * on the Go reader and Go's offline suite, which the composition root's suites do not hold.
 *
 * @param gitRunner - the recording git runner.
 * @returns the drift service.
 */
function createDriftService(gitRunner: RecordingGitRunner): AdoptionDriftService {
  const gitRepositoryService = new GitRepositoryService(gitRunner, gitExecutable);
  const processRunner = new InheritingProcessRunner();
  const toolchain = new InstalledWireToolchain(null);
  const readers = [new GoSurfaceReader(toolchain, processRunner)];
  const parityParts = createParityRunnerParts({
    processRunner,
    toolchain,
    readers,
    suites: [offlineGoSuite],
  });
  return new AdoptionDriftService({
    gitRepositoryService,
    adoptionReleasePathService: createReleasePathService(gitRepositoryService),
    readers,
    acceptedDriftService: createAcceptedDriftService(),
    parityCheck: new ParityRunnerService(parityParts),
  });
}

/**
 * Builds every service `adopt` runs, sharing one recording git runner, with the scripted GitHub API
 * as the forge and a fixed clock: steps 0 to 3 and 5 to 9 as the migrate module wires them for the
 * command (task 628-W), step 4 on Go's offline suite.
 *
 * @param host - the forge: the scripted GitHub API.
 * @param clock - the time the release-state step and the changelog read.
 * @returns the services.
 */
export function createAcceptanceServices(
  host: IReviewRequestHost,
  clock: IClock,
): IAcceptanceServices {
  const gitRunner = new RecordingGitRunner();
  const gitRepositoryService = new GitRepositoryService(gitRunner, gitExecutable);
  const gitBranchService = new GitBranchService(gitRunner, gitExecutable);
  const migrateModule = createMigrateModule(
    createConfigModule(createSourcePositionsModule().yamlSourceService),
    { fileSystem: new NodeFileSystem(), gitRepositoryService, gitBranchService },
    clock,
    createParityModuleParts(),
  );
  const json = new ReleaseJsonService();
  const versions = new VersionRulesService();
  const extraFiles = new ExtraFilesUpdaterService(json, new YamlSourceService());
  const releaseManifestService = new ReleaseManifestService(json);
  const forgeSteps = migrateModule.createAdoptionForgeSteps(host);
  return {
    migrateModule,
    adoptionDriftService: createDriftService(gitRunner),
    adoptionIntegrationService: forgeSteps.adoptionIntegrationService,
    adoptionInvariantService: migrateModule.adoptionInvariantService,
    adoptionPushService: forgeSteps.adoptionPushService,
    adoptionRollbackService: forgeSteps.adoptionRollbackService,
    adoptionReportService: migrateModule.adoptionReportService,
    releasePullRequestService: new ReleasePullRequestService(host, {
      versions,
      changelog: new ChangelogWriterService(clock),
      manifests: releaseManifestService,
      extraFiles,
      implicitFiles: new ImplicitVersionFilesService(json, extraFiles),
      titles: new ReleaseTitleService(versions),
    }),
    conventionalCommitService: new ConventionalCommitService(
      new GitCommitReaderService(gitRunner, gitExecutable),
    ),
    releaseManifestService,
    releaseConfigService: new ReleaseConfigService(json, new YamlSourceService()),
    gitRepositoryService,
    gitRunner,
  };
}
