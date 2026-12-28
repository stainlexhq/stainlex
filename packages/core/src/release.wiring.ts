import { diagnosticCatalogue, DiagnosticSuppressionService } from '@stainlex/diagnostics';
import {
  ChangelogWriterService,
  ConventionalCommitService,
  MaturityLadderService,
  ReleaseBreakDetectionService,
  ReleaseConfigService,
  ReleaseJsonService,
  ReleaseManifestService,
  VersionRulesService,
} from '@stainlex/release';
import { GitCommitReaderService, GitRepositoryService } from '@stainlex/repo';
import type { YamlSourceService } from '@stainlex/source-positions';
import {
  BreakingClassifierService,
  GoCompatibilityRules,
  GoSurfaceReader,
  PythonCompatibilityRules,
  PythonSurfaceReader,
  SurfaceDiffService,
  TypeScriptCompatibilityRules,
  TypeScriptSurfaceReader,
} from '@stainlex/surface';
import type { IClock } from '@stainlex/writer-kit';

import type { IPipelineParts } from './interfaces/i-pipeline-parts.js';
import type { IStainlexCore } from './interfaces/i-stainlex-core.js';
import type { BuildService } from './services/build.service.js';
import { EnvService } from './services/env.service.js';
import { ReleaseBreakFinderService } from './services/release-break-finder.service.js';
import { ReleaseStatusService } from './services/release-status.service.js';
import { ToolchainService } from './services/toolchain.service.js';
import type { ChildProcessService } from './services/child-process.service.js';

/**
 * Wires the release breaks' detection (F41, F38; task 578's `ReleaseBreakDetectionService`): the
 * surface readers and compatibility rules `stainlex diff --breaking` uses, for TypeScript, Python and
 * Go. Any other target has no reader, so its finder answers `null` and the caller raises
 * `Breaking/DetectionNotRun`.
 *
 * @param childProcessService - runs the Python and Go readers' tools.
 * @param gitRepositoryService - writes each revision's tree out.
 * @returns the finder release mode and `release status` share.
 */
export function createReleaseBreakFinder(
  childProcessService: ChildProcessService,
  gitRepositoryService: GitRepositoryService,
): ReleaseBreakFinderService {
  const toolchain = new ToolchainService(new EnvService());
  const detection = new ReleaseBreakDetectionService(
    gitRepositoryService,
    new BreakingClassifierService(new SurfaceDiffService(), [
      new TypeScriptCompatibilityRules(),
      new PythonCompatibilityRules(),
      new GoCompatibilityRules(),
    ]),
    new DiagnosticSuppressionService(diagnosticCatalogue),
  );
  return new ReleaseBreakFinderService(detection, [
    new TypeScriptSurfaceReader(),
    new PythonSurfaceReader(toolchain, childProcessService),
    new GoSurfaceReader(toolchain, childProcessService),
  ]);
}

/**
 * Binds `releaseStatus` to `ReleaseStatusService`, over the release package's services and the
 * build's lint pass.
 *
 * @param pipelineParts - the shared diagnostics module and the child-process service git runs through.
 * @param buildService - runs the lint pass the maturity ladder reads.
 * @param yamlSourceService - locates the release config's findings in its file.
 * @param clock - the one time source, which dates the changelog heading (P3).
 * @returns the pipeline method.
 */
export function createReleaseStatusMethod(
  pipelineParts: IPipelineParts,
  buildService: BuildService,
  yamlSourceService: YamlSourceService,
  clock: IClock,
): Pick<IStainlexCore, 'releaseStatus'> {
  const { childProcessService, diagnosticsModule } = pipelineParts;
  const releaseJsonService = new ReleaseJsonService();
  const gitRepositoryService = new GitRepositoryService(childProcessService, 'git');
  const releaseStatusService = new ReleaseStatusService({
    buildService,
    diagnosticsModule,
    gitRepositoryService,
    releaseBreakFinder: createReleaseBreakFinder(childProcessService, gitRepositoryService),
    conventionalCommitService: new ConventionalCommitService(
      new GitCommitReaderService(childProcessService, 'git'),
    ),
    versionRulesService: new VersionRulesService(),
    changelogWriterService: new ChangelogWriterService(clock),
    releaseConfigService: new ReleaseConfigService(releaseJsonService, yamlSourceService),
    releaseManifestService: new ReleaseManifestService(releaseJsonService),
    maturityLadderService: new MaturityLadderService(),
  });
  return {
    // It promises no network and has no `--offline` to say so: it only reads the repository.
    releaseStatus: (request) =>
      childProcessService.runOffline(() => releaseStatusService.releaseStatus(request)),
  };
}
