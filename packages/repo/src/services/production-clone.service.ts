import { stat } from 'node:fs/promises';
import { join } from 'node:path';

import { generatedBranch, productionRemote } from '../constants/generated-commit.constant.js';
import { IntegrateRepoInvalidException } from '../exceptions/integrate-repo-invalid.exception.js';
import type { IProductionCloneRequest } from '../interfaces/i-production-clone-request.js';
import type { GeneratedBranchService } from './generated-branch.service.js';
import type { GitRepositoryService } from './git-repository.service.js';

/** `org/repo`: two plain names, each without `/`, `\`, `:`, `#` or white space. */
const repositorySlugPattern = /^[^/\\:#\s]+\/[^/\\:#\s]+$/;

/**
 * Decides whether a directory is a clone `build --integrate` may commit onto (F37).
 *
 * @remarks
 * Stainlex's own rule, UNCONFIRMED against Stainless:
 * - the directory holds its own `.git` (a parent repository does not count);
 * - its `origin` URL ends in the target's `production_repo` as `org/repo`: an optional `.git` and
 *   trailing `/` are ignored, upper and lower case are treated alike, and whatever comes before is
 *   free (a host, `host:` or a directory);
 * - its `generated` branch, if it has one locally, is not checked out. A missing one is not a
 *   refusal: the commit creates it from `origin/generated`, or starts it (ON-39).
 *
 * `production_repo` is `org/repo[#branch]` (F37); the `#branch` names the release branch and does
 * not matter here. The caller gives the resolved value (`resolveProductionRepo`, ruling R36): a bare
 * `repo` is filed under `organization.github_org` before it reaches this check, so one is refused
 * only when no organisation files it.
 */
export class ProductionCloneService {
  /**
   * @param git - reads the clone's origin.
   * @param generatedBranchService - tells whether `generated` is checked out.
   */
  constructor(
    private readonly git: GitRepositoryService,
    private readonly generatedBranchService: GeneratedBranchService,
  ) {}

  /**
   * Refuses a directory that is not a clone of the target's production repository.
   *
   * @param request - the target, its output path and its `production_repo`.
   * @throws IntegrateRepoInvalidException when `production_repo` is unset or not `org/repo`, the
   *   path holds no `.git`, `origin` is missing or another repository, or `generated` is checked
   *   out.
   * @throws GitCommandFailedException when git cannot run in a directory that holds a `.git`.
   */
  async assertClone(request: IProductionCloneRequest): Promise<void> {
    const { target, outputPath } = request;
    const slug = this.parseSlug(request);
    if ((await stat(join(outputPath, '.git')).catch(() => null)) === null) {
      throw new IntegrateRepoInvalidException(
        target,
        outputPath,
        "it is not the top of a Git repository (no '.git' entry)",
      );
    }
    const originUrl = await this.git.readRemoteUrl(outputPath, productionRemote);
    if (originUrl === null) {
      throw new IntegrateRepoInvalidException(
        target,
        outputPath,
        `it has no '${productionRemote}' remote`,
      );
    }
    if (!this.isRepositoryUrl(originUrl, slug)) {
      throw new IntegrateRepoInvalidException(
        target,
        outputPath,
        `its '${productionRemote}' is ${originUrl}, not ${slug}`,
      );
    }
    if (await this.generatedBranchService.isBranchCheckedOut(outputPath, generatedBranch)) {
      throw new IntegrateRepoInvalidException(
        target,
        outputPath,
        `its '${generatedBranch}' branch is checked out, and committing onto it would desync that checkout`,
      );
    }
  }

  /**
   * Reads `org/repo` from a `production_repo`, dropping a `#branch`.
   *
   * @param request - the target and its `production_repo`.
   * @returns the `org/repo` part.
   * @throws IntegrateRepoInvalidException when it is unset or not `org/repo`.
   */
  private parseSlug(request: IProductionCloneRequest): string {
    const { target, outputPath, productionRepo } = request;
    if (productionRepo === null) {
      throw new IntegrateRepoInvalidException(
        target,
        outputPath,
        `targets.${target}.production_repo is not set`,
      );
    }
    const [slug = ''] = productionRepo.split('#');
    if (!repositorySlugPattern.test(slug)) {
      throw new IntegrateRepoInvalidException(
        target,
        outputPath,
        `targets.${target}.production_repo '${productionRepo}' is not org/repo[#branch]`,
      );
    }
    return slug;
  }

  /**
   * Tells whether a remote URL names the repository: https, `git@host:org/repo` or a path.
   *
   * @param url - the remote's configured URL.
   * @param slug - `org/repo`.
   * @returns whether the URL ends in the slug at a name boundary.
   */
  private isRepositoryUrl(url: string, slug: string): boolean {
    const normalised = url
      .trim()
      .replaceAll('\\', '/')
      .replace(/\/+$/, '')
      .replace(/\.git$/i, '')
      .toLowerCase();
    const wanted = slug.toLowerCase();
    return (
      normalised === wanted ||
      normalised.endsWith(`/${wanted}`) ||
      normalised.endsWith(`:${wanted}`)
    );
  }
}
