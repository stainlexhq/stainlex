import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

import { toPosixPath } from '@stainlex/config';
import type { GitRepositoryService, IGitPathState } from '@stainlex/repo';

import {
  importBackupDirectory,
  importBackupIndexFile,
} from '../constants/import-working-tree.constant.js';
import { ImportFileChangeKind } from '../enums/import-file-change-kind.enum.js';
import { ImportUnsafeFileReason } from '../enums/import-unsafe-file-reason.enum.js';
import { ImportBackupExistsException } from '../exceptions/import-backup-exists.exception.js';
import { ImportWritePathIsDirectoryException } from '../exceptions/import-write-path-is-directory.exception.js';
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
 * - Touched files must be tracked by git and clean as the user's own `git status` sees them, line-ending
 *   conversion included, and `git restore` must be able to write their bytes back exactly. Otherwise, and for any touched file outside a git working tree, the import
 *   is refused (exit `2`) unless `--allow-dirty`.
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
   * @param request - the start directory, the plan and `--allow-dirty`.
   * @returns the scope the plan is applied in.
   * @throws ImportWorkingTreeUnsafeException when a touched file cannot be restored by git and
   *   `--allow-dirty` was not passed.
   * @throws ImportBackupExistsException when an `--allow-dirty` run finds an earlier one's backup.
   * @throws ImportWritePathIsDirectoryException when a directory is where the plan writes a file.
   */
  async check(request: IWorkingTreeGuardRequest): Promise<IImportApplyScope> {
    const touchedPaths = this.listTouchedPaths(request.plan);
    const workTreeRoot = await this.gitRepositoryService.workingTree.findWorkTreeRoot(
      request.startDirectory,
    );
    const scope =
      workTreeRoot === null
        ? this.checkOutsideWorkTree(request, touchedPaths)
        : await this.checkWorkTree(request, touchedPaths, workTreeRoot);
    this.refuseEarlierBackup(scope);
    return scope;
  }

  /**
   * Checks a plan whose start directory is in no git working tree: every touched file is one git
   * cannot restore.
   *
   * @param request - the start directory, the plan and `--allow-dirty`.
   * @param touchedPaths - the existing files the plan changes.
   * @returns the scope, rooted at the deepest directory holding them all.
   * @throws ImportWorkingTreeUnsafeException when a file is touched and `--allow-dirty` was not passed.
   */
  private checkOutsideWorkTree(
    request: IWorkingTreeGuardRequest,
    touchedPaths: readonly string[],
  ): IImportApplyScope {
    const rootDirectory = this.findCommonDirectory([
      resolve(request.startDirectory),
      ...touchedPaths,
    ]);
    const unsafeFiles = touchedPaths.map((path) => ({
      path: toPosixPath(relative(rootDirectory, path)),
      reason: ImportUnsafeFileReason.untracked,
    }));
    this.refuseUnlessDirtyAllowed(rootDirectory, false, unsafeFiles, request.isDirtyAllowed);
    return {
      rootDirectory,
      isInWorkTree: false,
      isDirtyAllowed: request.isDirtyAllowed,
      touchedPaths,
      trackedPaths: [],
      restoreOptions: new Map(),
    };
  }

  /**
   * Checks a plan inside a git working tree: every touched file must be tracked and unchanged.
   *
   * @param request - the start directory, the plan and `--allow-dirty`.
   * @param touchedPaths - the existing files the plan changes.
   * @param workTreeRoot - the working tree's root, as git reports it.
   * @returns the scope.
   * @throws ImportWorkingTreeUnsafeException when a file is unsafe and `--allow-dirty` was not passed.
   */
  private async checkWorkTree(
    request: IWorkingTreeGuardRequest,
    touchedPaths: readonly string[],
    workTreeRoot: string,
  ): Promise<IImportApplyScope> {
    const rootDirectory = this.toLogicalRoot(request.startDirectory, workTreeRoot);
    const states = await this.gitRepositoryService.workingTree.readPathStates(
      rootDirectory,
      touchedPaths.map((path) => toPosixPath(relative(rootDirectory, path))),
    );
    const unsafeFiles = states.flatMap((state) => this.toUnsafeFile(state));
    this.refuseUnlessDirtyAllowed(rootDirectory, true, unsafeFiles, request.isDirtyAllowed);
    return {
      restoreOptions: request.isDirtyAllowed
        ? new Map()
        : await this.findRestoreOptions(rootDirectory, touchedPaths),
      rootDirectory,
      isInWorkTree: true,
      isDirtyAllowed: request.isDirtyAllowed,
      touchedPaths,
      trackedPaths: touchedPaths.filter((_path, index) => states[index]?.isTracked === true),
    };
  }

  /**
   * Finds, for each clean file, the git options that make `git restore` write its bytes as they are.
   *
   * @param rootDirectory - the working tree's root.
   * @param touchedPaths - the touched files, each clean and tracked.
   * @returns the options by absolute path.
   * @throws ImportWorkingTreeUnsafeException naming each file whose line endings no checkout gives
   *   back, which `--allow-dirty` would keep a copy of.
   */
  private async findRestoreOptions(
    rootDirectory: string,
    touchedPaths: readonly string[],
  ): Promise<ReadonlyMap<string, readonly string[]>> {
    const options = new Map<string, readonly string[]>();
    const unsafeFiles: IImportUnsafeFile[] = [];
    for (const touchedPath of touchedPaths) {
      const path = toPosixPath(relative(rootDirectory, touchedPath));
      const found = await this.gitRepositoryService.workingTree.findRestoreOptions(
        rootDirectory,
        path,
        readFileSync(touchedPath, 'utf8'),
      );
      if (found === null) {
        unsafeFiles.push({ path, reason: ImportUnsafeFileReason.lineEndings });
      } else {
        options.set(touchedPath, found);
      }
    }
    this.refuseUnlessDirtyAllowed(rootDirectory, true, unsafeFiles, false);
    return options;
  }

  /**
   * Spells the working tree's root the way the start directory reaches it, so paths under the start
   * directory are relative to it even through a symlink or junction (git reports the real path).
   *
   * @param startDirectory - the directory the import runs in, as the user gave it.
   * @param workTreeRoot - the working tree's root, as git reports it.
   * @returns the start directory's ancestor whose real path is the root; git's path when none is.
   */
  private toLogicalRoot(startDirectory: string, workTreeRoot: string): string {
    const realRoot = realpathSync.native(workTreeRoot);
    let directory = resolve(startDirectory);
    while (realpathSync.native(directory) !== realRoot) {
      if (dirname(directory) === directory) {
        return workTreeRoot;
      }
      directory = dirname(directory);
    }
    return directory;
  }

  /**
   * Refuses an `--allow-dirty` run that would back files up while an earlier one's backup is still
   * there, so the only copy of the user's bytes is never overwritten or deleted by a second undo.
   *
   * @param scope - the scope just checked.
   * @throws ImportBackupExistsException when `.stainlex/backup/` is not empty or its index file
   *   exists.
   */
  private refuseEarlierBackup(scope: IImportApplyScope): void {
    if (!scope.isDirtyAllowed || scope.touchedPaths.length === 0) {
      return;
    }
    const backupDirectory = join(scope.rootDirectory, importBackupDirectory);
    const hasBackup =
      (existsSync(backupDirectory) && readdirSync(backupDirectory).length > 0) ||
      existsSync(join(scope.rootDirectory, importBackupIndexFile));
    if (hasBackup) {
      throw new ImportBackupExistsException(toPosixPath(backupDirectory));
    }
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
      .filter(({ path, text }) => this.isOverwritten(path, text))
      .map(({ path }) => path);
    const retired = plan.fileChanges
      .filter((change) => change.kind !== ImportFileChangeKind.write && existsSync(change.path))
      .map((change) => change.path);
    return [...new Set([...retired, ...overwritten].map((path) => resolve(path)))];
  }

  /**
   * Tells whether a planned write replaces an existing file's bytes.
   *
   * @param path - the file, absolute.
   * @param text - its planned text, or `null` for a move destination taking the source's bytes.
   * @returns whether a file is there with other bytes; `false` for no file or the same bytes.
   * @throws ImportWritePathIsDirectoryException when a directory is at the path.
   */
  private isOverwritten(path: string, text: string | null): boolean {
    if (!existsSync(path)) {
      return false;
    }
    if (!statSync(path).isFile()) {
      throw new ImportWritePathIsDirectoryException(toPosixPath(path));
    }
    return text === null || readFileSync(path, 'utf8') !== text;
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
   * Throws when files are unsafe and `--allow-dirty` was not passed.
   *
   * @param directory - the root the files are listed from.
   * @param isInWorkTree - whether it is a git working tree.
   * @param unsafeFiles - the files git cannot restore.
   * @param isDirtyAllowed - whether `--allow-dirty` was passed.
   * @throws ImportWorkingTreeUnsafeException when there are any and it was not.
   */
  private refuseUnlessDirtyAllowed(
    directory: string,
    isInWorkTree: boolean,
    unsafeFiles: readonly IImportUnsafeFile[],
    isDirtyAllowed: boolean,
  ): void {
    if (unsafeFiles.length > 0 && !isDirtyAllowed) {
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
