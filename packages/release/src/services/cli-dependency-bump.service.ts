import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { IOutputFile } from '@stainlex/writer-kit';

import { goModulePath, goSumPath } from '../constants/go-module-files.constant.js';
import { CliBumpObstacle } from '../enums/cli-bump-obstacle.enum.js';
import type { ICliDependencyBumpRequest } from '../interfaces/i-cli-dependency-bump-request.js';
import type { ICliDependencyBump } from '../interfaces/i-cli-dependency-bump.js';
import type { IGoRequirement } from '../interfaces/i-go-requirement.js';
import type { GoModuleFilesService } from './go-module-files.service.js';
import type { GoModuleUpgradeService } from './go-module-upgrade.service.js';
import type { VersionRulesService } from './version-rules.service.js';

/** A version with a prerelease part: `v1.4.0-beta.1`. */
const prereleasePattern = /^v\d+\.\d+\.\d+-/u;

/**
 * Plans what a release of the Go SDK changes in its CLI's repository (F38, D207 R-1, M10 task 833): one `fix(deps)` commit of
 * `go.mod` and `go.sum`, which Go itself writes in a copy of the CLI (ruling R70).
 *
 * @remarks
 * - A `fix` raises the CLI's own version by a patch, whatever the SDK's release was: the CLI has its own version line.
 * - The next `build` reads the version and its hashes back from these files (`DependencyReleaseService` in core), so the
 *   generated files and the commit agree.
 */
export class CliDependencyBumpService {
  /**
   * @param goModuleFilesService - reads `go.mod` and `go.sum`.
   * @param goModuleUpgradeService - raises the requirement and builds the CLI with it.
   * @param versionRulesService - orders versions.
   */
  constructor(
    private readonly goModuleFilesService: GoModuleFilesService,
    private readonly goModuleUpgradeService: Pick<GoModuleUpgradeService, 'upgrade'>,
    private readonly versionRulesService: VersionRulesService,
  ) {}

  /**
   * Plans the commit.
   *
   * @param request - the CLI's files and the Go SDK's release.
   * @returns the files; none, with no `obstacle`, when the CLI has this version or a later one already.
   * @throws GoModuleDownloadFailedException when Go cannot load the released version.
   * @throws GoModuleUpgradeFailedException when the CLI does not build with it.
   */
  async planBump(request: ICliDependencyBumpRequest): Promise<ICliDependencyBump> {
    const { goMod, goSum, release } = request;
    const commitTitle = `fix(deps): bump ${release.path} to ${release.version}`;
    const required = this.findRequirement(goMod, release.path);
    if (required === undefined) {
      return { files: [], commitTitle, obstacle: CliBumpObstacle.otherModulePath };
    }
    if (this.isRaised(required, release, goSum)) {
      return { files: [], commitTitle, obstacle: null };
    }
    if (prereleasePattern.test(release.version) && !prereleasePattern.test(required.version)) {
      return { files: [], commitTitle, obstacle: CliBumpObstacle.prereleaseForStableCli };
    }
    const files = await this.upgradeCopy(request);
    // `go mod tidy` drops a requirement no file imports.
    const raisedGoMod = files.find(({ path }) => path === goModulePath)?.content ?? '';
    return this.findRequirement(raisedGoMod, release.path) === undefined
      ? { files: [], commitTitle, obstacle: CliBumpObstacle.otherModulePath }
      : { files, commitTitle, obstacle: null };
  }

  /** Whether the CLI has the released version, or a later one, with its hashes. */
  private isRaised(required: IGoRequirement, release: IGoRequirement, goSum: string): boolean {
    const order = this.versionRulesService.compareVersions(
      required.version.slice(1),
      release.version.slice(1),
    );
    return order >= 0 && this.goModuleFilesService.listSumLines(goSum, required).length > 0;
  }

  /** The module's line in `go.mod`, if it has one. */
  private findRequirement(goMod: string, modulePath: string): IGoRequirement | undefined {
    return this.goModuleFilesService
      .listRequirements(goMod)
      .find(({ path }) => path === modulePath);
  }

  /** Raises the CLI in a temporary copy, and reads both module files from it. */
  private async upgradeCopy({
    copyCli,
    release,
  }: ICliDependencyBumpRequest): Promise<IOutputFile[]> {
    const directory = await mkdtemp(join(tmpdir(), 'stainlex-cli-bump-'));
    try {
      await copyCli(directory);
      await this.goModuleUpgradeService.upgrade(directory, release);
      return [
        { path: goModulePath, content: await readFile(join(directory, goModulePath), 'utf8') },
        { path: goSumPath, content: await readFile(join(directory, goSumPath), 'utf8') },
      ];
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }
}
