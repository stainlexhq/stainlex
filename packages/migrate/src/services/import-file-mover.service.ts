import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, posix, relative } from 'node:path';

import { toPosixPath } from '@stainlex/config';
import type { GitRepositoryService } from '@stainlex/repo';

import {
  importBackupDirectory,
  importBackupIndexFile,
} from '../constants/import-working-tree.constant.js';
import type { IImportApplyRecord } from '../interfaces/i-import-apply-record.js';
import type { IImportApplyScope } from '../interfaces/i-import-apply-scope.js';
import type { IImportUndo } from '../interfaces/i-import-undo.js';
import type { IUndoShell } from '../ports/undo-shell.port.js';

/**
 * Moves and removes an import's files, backs them up under `--allow-dirty`, and builds the undo command
 * (M19 design §3.3).
 *
 * @remarks
 * - One interface for both kinds of file: a tracked file goes through `git mv` / `git rm`, so its
 *   history follows and git holds its bytes; any other file (untracked under `--allow-dirty`, or outside
 *   git) is renamed or unlinked.
 * - It changes only the paths it is given, after the working-tree guard has passed them, and never
 *   commits.
 * - The undo has two forms. On a clean tracked tree it is git's (`git restore`, `git clean`), which
 *   needs no copy. Under `--allow-dirty`, or outside git, it copies `.stainlex/backup/` back, puts the
 *   index entries back, and deletes what the import created, its own backup files included.
 */
export class ImportFileMoverService {
  /**
   * @param gitRepositoryService - runs `git mv` and `git rm` in the working tree.
   * @param undoShell - writes the undo for the user's shell.
   */
  constructor(
    private readonly gitRepositoryService: GitRepositoryService,
    private readonly undoShell: IUndoShell,
  ) {}

  /**
   * Copies every touched file to `.stainlex/backup/<path>` under the import's root, before any is
   * changed (`--allow-dirty`), and keeps the touched tracked files' index entries in
   * `.stainlex/backup.index`, so a staged version can be put back too.
   *
   * @param scope - the import's scope.
   * @returns the directories made, parent first.
   * @throws GitCommandFailedException when the index entries cannot be read.
   * @remarks The working-tree guard has refused a run that finds an earlier backup, so nothing here
   *   overwrites one.
   */
  async backUp(scope: IImportApplyScope): Promise<readonly string[]> {
    const createdDirectories: string[] = [];
    for (const path of scope.touchedPaths) {
      const backupPath = this.toBackupPath(scope, path);
      createdDirectories.push(...this.createParentDirectories(backupPath));
      copyFileSync(path, backupPath);
    }
    if (scope.trackedPaths.length > 0) {
      const indexEntries = await this.gitRepositoryService.workingTree.readIndexEntries(
        scope.rootDirectory,
        scope.trackedPaths.map((path) => this.toRootPath(scope, path)),
      );
      writeFileSync(join(scope.rootDirectory, importBackupIndexFile), indexEntries);
    }
    return createdDirectories;
  }

  /**
   * Moves one file; a file already at the destination is replaced. A folder the move leaves empty
   * (`.stainless/` once its workspace file has moved) is removed, up to the import's root.
   *
   * @param scope - the import's scope.
   * @param fromPath - the file, absolute.
   * @param toPath - where it goes, absolute.
   * @returns the directories made for the destination, parent first.
   * @throws GitCommandFailedException when `git mv` refuses.
   */
  async move(
    scope: IImportApplyScope,
    fromPath: string,
    toPath: string,
  ): Promise<readonly string[]> {
    const createdDirectories = this.createParentDirectories(toPath);
    if (scope.trackedPaths.includes(fromPath)) {
      await this.gitRepositoryService.workingTree.move(
        scope.rootDirectory,
        this.toRootPath(scope, fromPath),
        this.toRootPath(scope, toPath),
      );
    } else {
      renameSync(fromPath, toPath);
    }
    this.removeEmptyParents(scope, fromPath);
    return createdDirectories;
  }

  /**
   * Removes the folders a moved or deleted file left empty, from its own up to (not including) the import's
   * root; `git rm` may already have removed one. The undo needs no step for them: `git restore` and the backup copy (`mkdir -p`) make them
   * again.
   *
   * @param scope - the import's scope.
   * @param movedPath - the file that moved away or was deleted, absolute.
   */
  private removeEmptyParents(scope: IImportApplyScope, movedPath: string): void {
    const rootPath = toPosixPath(scope.rootDirectory);
    for (
      let directory = dirname(movedPath);
      toPosixPath(directory).startsWith(`${rootPath}/`);
      directory = dirname(directory)
    ) {
      if (!existsSync(directory)) {
        continue;
      }
      if (readdirSync(directory).length > 0) {
        return;
      }
      rmdirSync(directory);
    }
  }

  /**
   * Deletes one file, and the folders it leaves empty up to the import's root.
   *
   * @param scope - the import's scope.
   * @param path - the file, absolute.
   * @throws GitCommandFailedException when `git rm` refuses.
   */
  async remove(scope: IImportApplyScope, path: string): Promise<void> {
    if (scope.trackedPaths.includes(path)) {
      await this.gitRepositoryService.workingTree.remove(
        scope.rootDirectory,
        this.toRootPath(scope, path),
      );
    } else {
      rmSync(path);
    }
    this.removeEmptyParents(scope, path);
  }

  /**
   * Makes a file's missing parent directories.
   *
   * @param path - the file, absolute.
   * @returns the directories made, parent first; empty when the parent existed.
   */
  createParentDirectories(path: string): readonly string[] {
    const missing: string[] = [];
    for (let directory = dirname(path); !existsSync(directory); directory = dirname(directory)) {
      missing.unshift(directory);
    }
    mkdirSync(dirname(path), { recursive: true });
    return missing;
  }

  /**
   * Builds the commands that undo an applied import, for the user's shell.
   *
   * @param record - what the import changed.
   * @returns the commands, the shell they are for and the directory they run in.
   */
  buildUndo(record: IImportApplyRecord): IImportUndo {
    const { scope } = record;
    const isGitUndo = scope.isInWorkTree && !scope.isDirtyAllowed;
    return {
      directory: toPosixPath(scope.rootDirectory),
      shell: this.undoShell.kind,
      commands: isGitUndo ? this.buildGitUndo(record) : this.buildBackupUndo(record),
    };
  }

  /**
   * The git form: drop what the import staged, restore the touched files from `HEAD`, and delete
   * the files and directories it created.
   *
   * @param record - what the import changed.
   * @returns the commands.
   * @remarks The guard proved, for each touched file, which line-ending options make `git restore`
   *   write the bytes that were on disk; files that need none are restored with the user's own
   *   settings, which is what checked them out.
   */
  private buildGitUndo(record: IImportApplyRecord): readonly string[] {
    const { scope } = record;
    const created = this.toRootPaths(scope, record.createdFiles);
    return [
      ...this.unstageCreated(created),
      ...this.restoreTouched(scope),
      ...(created.length === 0
        ? []
        : [`git --literal-pathspecs clean -f -x -q -- ${this.list(created)}`]),
      ...this.removeCreatedDirectories(record),
    ];
  }

  /**
   * One `git restore` per set of line-ending options the touched files need.
   *
   * @param scope - the import's scope.
   * @returns the commands, in the order the options are first needed.
   */
  private restoreTouched(scope: IImportApplyScope): readonly string[] {
    const pathsByOptions = new Map<string, string[]>();
    for (const path of scope.touchedPaths) {
      const options = (scope.restoreOptions.get(path) ?? []).map((option) => `${option} `).join('');
      pathsByOptions.set(options, [
        ...(pathsByOptions.get(options) ?? []),
        this.toRootPath(scope, path),
      ]);
    }
    return [...pathsByOptions].map(
      ([options, paths]) =>
        `git ${options}--literal-pathspecs restore --source=HEAD --staged --worktree -- ${this.list(paths)}`,
    );
  }

  /**
   * The backup form: put back the index entries, delete what the import created, copy each backed-up
   * file back, then delete only the backup files this run wrote and the directories it made.
   *
   * @param record - what the import changed.
   * @returns the commands.
   */
  private buildBackupUndo(record: IImportApplyRecord): readonly string[] {
    const { undoShell } = this;
    const { scope } = record;
    const created = this.toRootPaths(scope, record.createdFiles);
    const touched = this.toRootPaths(scope, scope.touchedPaths);
    const indexFiles =
      scope.isDirtyAllowed && scope.trackedPaths.length > 0 ? [importBackupIndexFile] : [];
    return [
      ...(scope.isInWorkTree ? this.unstageCreated(created) : []),
      ...indexFiles.map((indexFile) => undoShell.restoreIndex(indexFile)),
      ...(created.length === 0 ? [] : [undoShell.deleteFiles(created)]),
      ...(touched.length === 0 ? [] : this.copyBackupsBack(touched, indexFiles)),
      ...this.removeCreatedDirectories(record),
    ];
  }

  /**
   * Copies each backed-up file back, then deletes the files the backup wrote.
   *
   * @param touched - the touched files, from the root; at least one.
   * @param indexFiles - the kept index entries, when there are any.
   * @returns the commands.
   */
  private copyBackupsBack(
    touched: readonly string[],
    indexFiles: readonly string[],
  ): readonly string[] {
    const toBackup = (path: string): string => `${importBackupDirectory}/${path}`;
    return [
      this.undoShell.makeDirectories([...new Set(touched.map((path) => posix.dirname(path)))]),
      ...touched.map((path) => this.undoShell.copyFile(toBackup(path), path)),
      this.undoShell.deleteFiles([...touched.map(toBackup), ...indexFiles]),
    ];
  }

  /**
   * The command that deletes the directories the import made, child before parent; they are empty
   * once the files in them are gone.
   *
   * @param record - what the import changed.
   * @returns the command, or none.
   */
  private removeCreatedDirectories(record: IImportApplyRecord): readonly string[] {
    const directories = this.toRootPaths(record.scope, [...record.createdDirectories].reverse());
    return directories.length === 0 ? [] : [this.undoShell.deleteEmptyDirectories(directories)];
  }

  /**
   * The command that takes created files out of the index (a `git mv` destination is staged).
   *
   * @param created - the created files, from the root.
   * @returns the command, or none.
   */
  private unstageCreated(created: readonly string[]): readonly string[] {
    return created.length === 0
      ? []
      : [`git --literal-pathspecs rm -r -q -f --cached --ignore-unmatch -- ${this.list(created)}`];
  }

  /**
   * Where `--allow-dirty` keeps a touched file's copy.
   *
   * @param scope - the import's scope.
   * @param path - the touched file, absolute.
   * @returns its backup's absolute path.
   */
  private toBackupPath(scope: IImportApplyScope, path: string): string {
    return join(scope.rootDirectory, importBackupDirectory, relative(scope.rootDirectory, path));
  }

  /**
   * Writes a path from the import's root, with forward slashes, as git and the undo take it.
   *
   * @param scope - the import's scope.
   * @param path - an absolute path.
   * @returns the POSIX path from the root (`.` for the root itself).
   */
  private toRootPath(scope: IImportApplyScope, path: string): string {
    const rootPath = toPosixPath(relative(scope.rootDirectory, path));
    return rootPath === '' ? '.' : rootPath;
  }

  /** Several paths from the import's root. */
  private toRootPaths(scope: IImportApplyScope, paths: readonly string[]): readonly string[] {
    return paths.map((path) => this.toRootPath(scope, path));
  }

  /** Paths quoted for the undo's shell and separated by spaces, as a git command takes them. */
  private list(paths: readonly string[]): string {
    return paths.map((path) => this.undoShell.quote(path)).join(' ');
  }
}
