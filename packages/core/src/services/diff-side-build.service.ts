import { mkdir, realpath } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';

import { ConfigFileNotFoundException } from '@stainlex/config';
import { DiagnosticSeverity, type DomainException, FailOnThreshold } from '@stainlex/diagnostics';
import type { GitRepositoryService } from '@stainlex/repo';

import { DiffBuildFailedException } from '../exceptions/diff-build-failed.exception.js';
import { RevisionConfigNotFoundException } from '../exceptions/revision-config-not-found.exception.js';
import type { IBuildRequest } from '../interfaces/i-build-request.js';
import type { IDiffRequest } from '../interfaces/i-diff-request.js';
import type { IDiffSide } from '../interfaces/i-diff-side.js';
import type { BuildService } from './build.service.js';
import type { WorkspaceRelativePathService } from './workspace-relative-path.service.js';

/**
 * Builds one side of a diff into a scratch directory (F41, M6 design §3.1 item 6).
 *
 * @remarks
 * - A revision's spec and config are read from a copy of its tree written into the scratch root
 *   (`GitRepositoryService.archiveRevision`), started at the same place in the copy as stainlex was
 *   started in the repository. The working tree is read where it is.
 * - Every target is written under the scratch root, never to a workspace output path, and its test
 *   step is skipped: the diff reads the surface, and the compile check reads the generated tests.
 *   Skipping the test step is stainlex's own choice, UNCONFIRMED against Stainless.
 * - The build runs with `--fail-on never`: only a failed build, not a finding, stops the diff. Its
 *   own diagnostics are not the diff's findings; the side carries them for a caller that compares
 *   the two builds (the action's `preview` mode), and `stainlex diff` leaves them out.
 * - The head is written under `headOutputRoot` when the request names one, so it outlives the
 *   scratch directory.
 */
export class DiffSideBuildService {
  /**
   * @param buildService - runs the pipeline.
   * @param git - writes a revision's tree.
   * @param workspaceRelativePathService - makes a failed side's diagnostics' paths relative to its
   *   workspace root, so a caller can point at the spot in the revision that broke.
   */
  constructor(
    private readonly buildService: BuildService,
    private readonly git: GitRepositoryService,
    private readonly workspaceRelativePathService: WorkspaceRelativePathService,
  ) {}

  /**
   * Builds a side.
   *
   * @param request - the diff's request.
   * @param side - `base` or `head`; names the side's scratch directories.
   * @param scratchRoot - the diff's scratch directory.
   * @returns the side's model, targets, ignore rules and path scope.
   * @throws DiffBuildFailedException when the side does not build into an SDK.
   * @throws RevisionConfigNotFoundException when a revision holds no config.
   * @throws DomainException the build raised deliberately, such as a missing spec; passed through.
   */
  async build(
    request: IDiffRequest,
    side: 'base' | 'head',
    scratchRoot: string,
  ): Promise<IDiffSide> {
    const revision = side === 'base' ? request.base : request.head;
    const outputRoot =
      side === 'head' && request.headOutputRoot !== undefined
        ? request.headOutputRoot
        : join(scratchRoot, `${side}-output`);
    const buildRequest: IBuildRequest = {
      ...request,
      startDirectory: await this.resolveStartDirectory(request, revision, join(scratchRoot, side)),
      isHistoricalRevision: revision !== null,
      failOn: FailOnThreshold.never,
      isTestStepSkipped: true,
      isIntegrating: false,
      isPushing: false,
      isResuming: false,
      scratchOutputRoot: outputRoot,
    };
    const { outcome, model, suppressionRules, pathScope, targets, githubOrg } =
      await this.buildService.buildWithModel(buildRequest);
    if (outcome.error !== null) {
      throw this.toSideError(outcome.error, request, side);
    }
    if (outcome.isFailing || model === null) {
      throw new DiffBuildFailedException(
        side,
        revision,
        this.workspaceRelativePathService.toRelativeDiagnostics(
          outcome.diagnostics.filter(
            ({ severity }) =>
              severity === DiagnosticSeverity.error || severity === DiagnosticSeverity.fatal,
          ),
          pathScope,
        ),
      );
    }
    return {
      outputRoot,
      model,
      targets,
      githubOrg,
      writtenTargets: outcome.writtenTargets.map(({ target }) => target).sort(),
      suppressionRules,
      pathScope,
      diagnostics: outcome.diagnostics,
    };
  }

  /**
   * Names the side whose revision holds no config; any other failure is passed on as it is.
   *
   * @param error - what ended the build.
   * @param request - the diff's request.
   * @param side - `base` or `head`.
   * @returns the error to throw.
   */
  private toSideError(
    error: DomainException,
    request: IDiffRequest,
    side: 'base' | 'head',
  ): DomainException {
    const revision = side === 'base' ? request.base : request.head;
    return error instanceof ConfigFileNotFoundException && revision !== null
      ? new RevisionConfigNotFoundException(side, revision, request.configOverride)
      : error;
  }

  /**
   * Finds where the build starts: the request's own directory for the working tree, else the same
   * place inside a copy of the revision's tree.
   *
   * @param request - the diff's request.
   * @param revision - the revision, or `null` for the working tree.
   * @param treeDirectory - where the revision's tree is written.
   * @returns the start directory.
   */
  private async resolveStartDirectory(
    request: IDiffRequest,
    revision: string | null,
    treeDirectory: string,
  ): Promise<string> {
    if (revision === null) {
      return request.startDirectory;
    }
    const repositoryRoot = await realpath(await this.git.resolveTopLevel(request.startDirectory));
    await mkdir(treeDirectory, { recursive: true });
    await this.git.archiveRevision(repositoryRoot, revision, treeDirectory);
    return join(
      treeDirectory,
      relative(repositoryRoot, await realpath(resolve(request.startDirectory))),
    );
  }
}
