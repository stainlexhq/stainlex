import { existsSync, readFileSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';

import { toPosixPath } from '@stainlex/config';
import type { GitRepositoryService, IGitPathState } from '@stainlex/repo';

import { ImportFileChangeKind } from '../enums/import-file-change-kind.enum.js';
import { ImportUnsafeFileReason } from '../enums/import-unsafe-file-reason.enum.js';
import { ImportWorkingTreeUnsafeException } from '../exceptions/import-working-tree-unsafe.exception.js';
import type { IImportApplyScope } from '../interfaces/i-import-apply-scope.js';
import type { IImportFileChange } from '../interfaces/i-import-file-change.js';
import type { IImportPlan } from '../interfaces/i-import-plan.js';
import type { IImportUnsafeFile } from '../interfaces/i-import-unsafe-file.js';
import type { IPlannedFileWrite } from '../interfaces/i-planned-file-write.js';
import type { IWorkingTreeGuardRequest } from '../interfaces/i-working-tree-guard-request.js';

/**
 * Decides whether an import may change the working tree (M19 design §3.3, D184), before any file is
 * changed.
 *
 * @remarks
 * - A file is touched when the plan moves or deletes it, or writes over it with different bytes. A
 *   new file, or one that already holds exactly the planned bytes (a resumed import), is not.
 * - Touched files must be tracked by git and unmodified, byte for byte, so the printed `git restore`
 *   puts every byte back. Otherwise, and for any touched file outside a git working tree, the import
 *   is refused (exit `2`) unless `--force`.
 * - It reads files and git state only; it changes nothing.
 */
export class WorkingTreeGuardService {
  /**
   * @param gitRepositoryService - finds the working tree and reads the touched files' state.
   */
  constructor(private readonly gitRepositoryService: GitRepositoryService) {}

  /**
   * Checks the working tree for a plan.
   *
   * @param request - the start directory, the plan and `--force`.
   * @returns the scope the plan is applied in.
   * @throws ImportWorkingTreeUnsafeException when a touched file cannot be restored by git and
   *   `--force` was not passed.
   */
  async check(request: IWorkingTreeGuardRequest): Promise<IImportApplyScope> {
    const touchedPaths = this.listTouchedPaths(request.plan);
    const { workingTree } = this.gitRepositoryService;
    const workTreeRoot = await workingTree.findWorkTreeRoot(request.startDirectory);
    if (workTreeRoot === null) {
      const rootDirectory = this.findCommonDirectory([
        resolve(request.startDirectory),
        ...touchedPaths,
      ]);
      const unsafeFiles = touchedPaths.map((path) => ({
        path: toPosixPath(relative(rootDirectory, path)),
        reason: ImportUnsafeFileReason.untracked,
      }));
      this.refuseUnlessForced(rootDirectory, false, unsafeFiles, request.isForced);
      return {
        rootDirectory,
        isInWorkTree: false,
        isForced: request.isForced,
        touchedPaths,
        trackedPaths: [],
      };
    }
    const states = await workingTree.readPathStates(
      workTreeRoot,
      touchedPaths.map((path) => toPosixPath(relative(workTreeRoot, path))),
    );
    const unsafeFiles = states.flatMap((state) => this.toUnsafeFile(state));
    this.refuseUnlessForced(workTreeRoot, true, unsafeFiles, request.isForced);
    return {
      rootDirectory: workTreeRoot,
      isInWorkTree: true,
      isForced: request.isForced,
      touchedPaths,
      trackedPaths: touchedPaths.filter((_path, index) => states[index]?.isTracked === true),
    };
  }

  /**
   * Lists the existing files a plan moves, deletes or writes over with different bytes.
   *
   * @param plan - the plan.
   * @returns their absolute paths, each once, in plan order.
   */
  listTouchedPaths(plan: IImportPlan): readonly string[] {
    const writes: IPlannedFileWrite[] = [
      ...this.toPlannedWrite(plan.configPath, plan.configText),
      ...(plan.workspaceFilePath === null
        ? []
        : this.toPlannedWrite(plan.workspaceFilePath, plan.workspaceFile)),
      ...plan.fileChanges.flatMap((change) => this.toChangeWrite(change)),
    ];
    const overwritten = writes
      .filter(
        ({ path, text }) =>
          existsSync(path) && (text === null || readFileSync(path, 'utf8') !== text),
      )
      .map(({ path }) => path);
    const retired = plan.fileChanges
      .filter((change) => change.kind !== ImportFileChangeKind.write && existsSync(change.path))
      .map((change) => change.path);
    return [...new Set([...retired, ...overwritten].map((path) => resolve(path)))];
  }

  /**
   * A write of a file the plan holds the text of; none when the text is unchanged (`null`).
   *
   * @param path - the file.
   * @param text - its planned text, or `null` when the plan leaves it as it is.
   * @returns the write, or nothing.
   */
  private toPlannedWrite(path: string, text: string | null): IPlannedFileWrite[] {
    return text === null ? [] : [{ path, text }];
  }

  /**
   * The write a file change makes: a write's file, or a move's destination.
   *
   * @param change - the change.
   * @returns the write, or nothing for a remove.
   */
  private toChangeWrite(change: IImportFileChange): IPlannedFileWrite[] {
    if (change.kind === ImportFileChangeKind.write) {
      return this.toPlannedWrite(change.path, change.text);
    }
    if (change.kind === ImportFileChangeKind.move && change.destination !== null) {
      return [{ path: change.destination, text: change.text }];
    }
    return [];
  }

  /**
   * Names why git could not restore a file, if it could not.
   *
   * @param state - the file's git state.
   * @returns the unsafe file, or nothing when it is tracked and unchanged.
   */
  private toUnsafeFile(state: IGitPathState): IImportUnsafeFile[] {
    if (!state.isTracked) {
      return [{ path: state.path, reason: ImportUnsafeFileReason.untracked }];
    }
    if (state.isStaged) {
      return [{ path: state.path, reason: ImportUnsafeFileReason.staged }];
    }
    return state.isModified ? [{ path: state.path, reason: ImportUnsafeFileReason.modified }] : [];
  }

  /**
   * Throws when files are unsafe and `--force` was not passed.
   *
   * @param directory - the root the files are listed from.
   * @param isInWorkTree - whether it is a git working tree.
   * @param unsafeFiles - the files git cannot restore.
   * @param isForced - whether `--force` was passed.
   * @throws ImportWorkingTreeUnsafeException when there are any and it was not.
   */
  private refuseUnlessForced(
    directory: string,
    isInWorkTree: boolean,
    unsafeFiles: readonly IImportUnsafeFile[],
    isForced: boolean,
  ): void {
    if (unsafeFiles.length > 0 && !isForced) {
      throw new ImportWorkingTreeUnsafeException(toPosixPath(directory), isInWorkTree, unsafeFiles);
    }
  }

  /**
   * Finds the deepest directory holding a directory and every given file.
   *
   * @param paths - the start directory first, then the files, absolute.
   * @returns the common directory.
   */
  private findCommonDirectory(paths: readonly string[]): string {
    const [startDirectory = '', ...files] = paths;
    let common = startDirectory;
    for (const file of files) {
      while (this.isOutside(common, file) && dirname(common) !== common) {
        common = dirname(common);
      }
    }
    return common;
  }

  /**
   * Tells whether a file is outside a directory.
   *
   * @param directory - the directory.
   * @param file - the file.
   * @returns whether the file's path from the directory climbs out of it.
   */
  private isOutside(directory: string, file: string): boolean {
    const path = relative(directory, file);
    return path === '..' || path.startsWith(`..${sep}`) || isAbsolute(path);
  }
}
