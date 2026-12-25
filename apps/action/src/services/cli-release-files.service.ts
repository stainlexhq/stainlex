import { DiagnosticSeverity } from '@stainlex/diagnostics';
import { goModulePath, goSumPath, type IReleasePullRequestPlan } from '@stainlex/release';
import { type IOutputFile, toVersionedGoModulePath } from '@stainlex/writer-kit';

import type { IReleaseModeParts } from '../interfaces/i-release-mode-parts.js';
import type { IReleaseRunContext } from '../interfaces/i-release-run-context.js';

/** The file that tells a CLI's users how to install it. */
const readmePath = 'README.md';

/** The major version a module path can end in. */
const majorSuffixPattern = /\/v\d+$/u;

/**
 * What the release pull request of a CLI needs beyond every SDK's (F30, F38, M10 task 833): the module path of the version it
 * releases, and a module people can install.
 *
 * @remarks
 * The path is decided anew for each version from the config, by the rule `build` uses (`toVersionedGoModulePath`, ruling
 * R42). So a CLI `build` already wrote for that version is not changed, and a first release of a major version moves its
 * imports in the same pull request.
 */
export class CliReleaseFilesService {
  /**
   * @param parts - git and the readers of the Go module's files.
   */
  constructor(private readonly parts: IReleaseModeParts) {}

  /**
   * Tells whether `go install` would work for the CLI as `next` has it.
   *
   * @param context - the run's context.
   * @param sourceCommit - `next`'s tip.
   * @returns `true` for every other target; `false` after raising `Release/CliNotInstallable` (Warning).
   */
  async isInstallable(context: IReleaseRunContext, sourceCommit: string): Promise<boolean> {
    if (context.target.cliModulePath === null) {
      return true;
    }
    const goMod = (await this.readFile(context, sourceCommit, goModulePath)) ?? '';
    const goSum = (await this.readFile(context, sourceCommit, goSumPath)) ?? '';
    const problem = this.parts.goModuleFilesService.findInstallProblem(goMod, goSum);
    if (problem === null) {
      return true;
    }
    context.collector.add({
      code: 'Release/CliNotInstallable',
      severity: DiagnosticSeverity.warning,
      message: `The CLI cannot be released yet, so its release pull request was not opened or updated: ${problem}.`,
      location: { spec: null, config: null, surface: null },
      target: context.target.name,
      fix: "Release the Go SDK first, which raises the CLI to it; for a replaced module, run './scripts/unlink' and commit.",
    });
    return false;
  }

  /**
   * Adds the files that move the CLI to the module path of the version it releases.
   *
   * @param context - the run's context.
   * @param sourceCommit - `next`'s tip, whose tree the pull request carries.
   * @param plan - the planned pull request.
   * @returns the plan's files, with those that name the path changed; as given for every other target, and when the
   *   repository's module is not the one the config names.
   */
  async listFiles(
    context: IReleaseRunContext,
    sourceCommit: string,
    plan: IReleasePullRequestPlan,
  ): Promise<readonly IOutputFile[]> {
    const { cliModulePath } = context.target;
    if (cliModulePath === null) {
      return plan.files;
    }
    const goMod = (await this.readFile(context, sourceCommit, goModulePath)) ?? '';
    const from = this.parts.goModuleFilesService.readModulePath(goMod);
    const to = toVersionedGoModulePath(cliModulePath, plan.version);
    const isOwnModule =
      from?.replace(majorSuffixPattern, '') === cliModulePath.replace(majorSuffixPattern, '');
    if (from === null || from === to || !isOwnModule) {
      return plan.files;
    }
    const moved = this.parts.goModuleFilesService.moveModule(
      await this.readModuleFiles(context, sourceCommit, plan.files),
      from,
      to,
    );
    const movedPaths = new Set(moved.map(({ path }) => path));
    return [...plan.files.filter(({ path }) => !movedPaths.has(path)), ...moved];
  }

  /** Every file that can name the module, as the pull request has it: the plan's own text where it has one. */
  private async readModuleFiles(
    context: IReleaseRunContext,
    sourceCommit: string,
    planFiles: readonly IOutputFile[],
  ): Promise<IOutputFile[]> {
    const paths = await this.parts.gitRepositoryService.pathHistory.listFilesAt(
      context.repositoryPath,
      sourceCommit,
    );
    const files: IOutputFile[] = [];
    for (const path of paths) {
      if (path.endsWith('.go') || path === goModulePath || path === readmePath) {
        const planned = planFiles.find((file) => file.path === path)?.content;
        const content = planned ?? (await this.readFile(context, sourceCommit, path));
        files.push({ path, content: content ?? '' });
      }
    }
    return files;
  }

  private readFile(
    { repositoryPath }: IReleaseRunContext,
    commit: string,
    path: string,
  ): Promise<string | null> {
    return this.parts.gitRepositoryService.history.readFileAt(repositoryPath, commit, path);
  }
}
