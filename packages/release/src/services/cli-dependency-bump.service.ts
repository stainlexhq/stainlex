import type { ICliDependencyBumpRequest } from '../interfaces/i-cli-dependency-bump-request.js';
import type { ICliDependencyBump } from '../interfaces/i-cli-dependency-bump.js';
import type { GoModuleFilesService } from './go-module-files.service.js';
import type { GoModuleSumService } from './go-module-sum.service.js';
import type { VersionRulesService } from './version-rules.service.js';

/**
 * Plans what a release of the Go SDK changes in its CLI's repository (F38, D207 R-1, M10 task 833): one `fix(deps)` commit
 * that raises the requirement in `go.mod` and gives `go.sum` the new version's two lines.
 *
 * @remarks
 * - A `fix` raises the CLI's own version by a patch, whatever the SDK's release was: the CLI has its own version line.
 * - The next `build` reads both values back from these files (`DependencyReleaseService` in core), so the generated files
 *   and the commit agree.
 */
export class CliDependencyBumpService {
  /**
   * @param goModuleFilesService - reads and rewrites `go.mod` and `go.sum`.
   * @param goModuleSumService - reads the released version's hashes.
   * @param versionRulesService - orders versions.
   */
  constructor(
    private readonly goModuleFilesService: GoModuleFilesService,
    private readonly goModuleSumService: GoModuleSumService,
    private readonly versionRulesService: VersionRulesService,
  ) {}

  /**
   * Plans the commit.
   *
   * @param request - the CLI's files and the Go SDK's release.
   * @returns the files; none, with no `problem`, when the CLI has this version or a later one already.
   * @throws GoModuleDownloadFailedException when Go cannot load the released version.
   */
  async planBump({
    goMod,
    goSum,
    release,
  }: ICliDependencyBumpRequest): Promise<ICliDependencyBump> {
    const commitTitle = `fix(deps): bump ${release.path} to ${release.version}`;
    const required = this.goModuleFilesService
      .listRequirements(goMod)
      .find(({ path }) => path === release.path);
    if (required === undefined) {
      const problem = `its go.mod does not require ${release.path}, the path the Go SDK is released under`;
      return { files: [], commitTitle, problem };
    }
    const order = this.versionRulesService.compareVersions(
      required.version.slice(1),
      release.version.slice(1),
    );
    const hasSumLines = this.goModuleFilesService.listSumLines(goSum, required).length > 0;
    if (hasSumLines && order >= 0) {
      return { files: [], commitTitle, problem: null };
    }
    const sumLines = await this.goModuleSumService.resolveSumLines(release);
    const files = this.goModuleFilesService.raiseRequirement(goMod, goSum, release, sumLines);
    return { files, commitTitle, problem: null };
  }
}
