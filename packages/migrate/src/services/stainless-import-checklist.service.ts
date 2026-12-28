import { realpathSync } from 'node:fs';
import { join, relative } from 'node:path';

import { stainlessConfigFileName, toPosixPath } from '@stainlex/config';
import type { GitRepositoryService, IGitGrepMatch } from '@stainlex/repo';

import {
  renamedConfigChecklistAction,
  severalConfigsChecklistAction,
  stainlessSettingsChecklist,
  stainlessUploadActionCoordinate,
  uploadActionChecklistAction,
  workflowDirectoryPrefix,
} from '../constants/stainless-import.constant.js';
import type { IImportChecklistItem } from '../interfaces/i-import-checklist-item.js';
import type { IStainlessChecklistRequest } from '../interfaces/i-stainless-checklist-request.js';

/** A workflow step's `uses:` key, which names the action the step runs. */
const usesKeyPattern = /(?:^|\s|-)uses:/;

/**
 * Lists the steps a Stainless import leaves to the user (M19 design appendix §5.2, C9–C12).
 *
 * @remarks
 * - One `git grep -n` over the tracked files finds each workflow `uses:` line of the Stainless
 *   upload action (C9) and each other line still naming a Stainless config (the failure mode
 *   "another tool still reads it"), each with its file and line. The Stainless files the import
 *   retires are not listed. Outside a git work tree there are no tracked files, so no line is
 *   listed.
 * - Then several per-project configs with nothing naming one (C2), then the repository settings,
 *   branches and App (C10–C12), in a fixed order (P3). Workflow files keep their names: a renamed
 *   workflow breaks the branch-protection checks that name its job.
 */
export class StainlessImportChecklistService {
  /**
   * @param gitRepositoryService - finds the work tree and searches its tracked files.
   */
  constructor(private readonly gitRepositoryService: GitRepositoryService) {}

  /**
   * Builds the checklist.
   *
   * @param request - the start directory, the retired files and any unnamed configs.
   * @returns the steps, in a stable order.
   * @throws GitCommandFailedException when git cannot run.
   */
  async buildChecklist(request: IStainlessChecklistRequest): Promise<IImportChecklistItem[]> {
    const repositoryLines = await this.listRepositoryLines(request);
    const severalConfigs =
      request.unnamedConfigPaths.length === 0
        ? []
        : [
            {
              location: request.unnamedConfigPaths
                .map((path) => toPosixPath(relative(request.startDirectory, path)))
                .join(', '),
              action: severalConfigsChecklistAction,
            },
          ];
    return [...repositoryLines, ...severalConfigs, ...stainlessSettingsChecklist];
  }

  /**
   * Lists the tracked lines that use the upload action, then those naming a Stainless config.
   *
   * @param request - the start directory and the retired files.
   * @returns one step per line, each set ordered by file and line.
   */
  private async listRepositoryLines(
    request: IStainlessChecklistRequest,
  ): Promise<IImportChecklistItem[]> {
    const { workingTree } = this.gitRepositoryService;
    const rootDirectory = await workingTree.findWorkTreeRoot(request.startDirectory);
    if (rootDirectory === null) {
      return [];
    }
    // git names the root by its real path, so the start directory is compared by its own.
    const startFromRoot = relative(rootDirectory, realpathSync.native(request.startDirectory));
    const retired = new Set(
      request.retiredPaths.map((path) =>
        toPosixPath(join(startFromRoot, relative(request.startDirectory, path))),
      ),
    );
    const matches = (
      await workingTree.grepTrackedFiles(rootDirectory, [
        stainlessUploadActionCoordinate,
        stainlessConfigFileName,
      ])
    ).filter((match) => !retired.has(match.path));
    return [
      ...matches
        .filter((match) => this.isUploadActionUse(match))
        .map((match) => this.toItem(match, uploadActionChecklistAction)),
      ...matches
        .filter((match) => match.text.includes(stainlessConfigFileName))
        .map((match) => this.toItem(match, renamedConfigChecklistAction)),
    ];
  }

  /**
   * Tells whether a line is a workflow step using the Stainless upload action.
   *
   * @param match - the line.
   * @returns whether it is a `uses:` line of the action in a workflow file.
   */
  private isUploadActionUse(match: IGitGrepMatch): boolean {
    return (
      match.path.startsWith(workflowDirectoryPrefix) &&
      match.text.includes(stainlessUploadActionCoordinate) &&
      usesKeyPattern.test(match.text)
    );
  }

  /**
   * Turns a line into a step.
   *
   * @param match - the line.
   * @param action - what to do there.
   * @returns the step, located `<file>:<line>`.
   */
  private toItem(match: IGitGrepMatch, action: string): IImportChecklistItem {
    return { location: `${match.path}:${String(match.line)}`, action };
  }
}
