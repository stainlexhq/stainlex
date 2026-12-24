import { copyFileSync, existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';

import { toPosixPath } from '@stainlex/config';
import type { GitRepositoryService } from '@stainlex/repo';

import { importBackupDirectory } from '../constants/import-working-tree.constant.js';
import type { IImportApplyRecord } from '../interfaces/i-import-apply-record.js';
import type { IImportApplyScope } from '../interfaces/i-import-apply-scope.js';
import type { IImportUndo } from '../interfaces/i-import-undo.js';

/**
 * Moves and removes an import's files, backs them up under `--force`, and builds the undo command
 * (M19 design §3.3).
 *
 * @remarks
 * - One interface for both kinds of file: a tracked file goes through `git mv` / `git rm`, so its
 *   history follows and git holds its bytes; any other file (untracked under `--force`, or outside
 *   git) is renamed or unlinked.
 * - It changes only the paths it is given, after the working-tree guard has passed them, and never
 *   commits.
 * - The undo has two forms. On a clean tracked tree it is git's (`git restore`, `git clean`), which
 *   needs no copy. Under `--force`, or outside git, it copies `.stainlex/backup/` back and deletes
 *   what the import created.
 */
export class ImportFileMoverService {
  /**
   * @param gitRepositoryService - runs `git mv` and `git rm` in the working tree.
   */
  constructor(private readonly gitRepositoryService: GitRepositoryService) {}

  /**
   * Copies every touched file to `.stainlex/backup/<path>` under the import's root, before any is
   * changed (`--force`).
   *
   * @param scope - the import's scope.
   * @returns the directories made outside the backup's own tree (`.stainlex/` when it was absent).
   */
  backUp(scope: IImportApplyScope): readonly string[] {
    const stainlexDirectory = dirname(join(scope.rootDirectory, importBackupDirectory));
    const createdDirectories = existsSync(stainlexDirectory) ? [] : [stainlexDirectory];
    for (const path of scope.touchedPaths) {
      const backupPath = this.toBackupPath(scope, path);
      mkdirSync(dirname(backupPath), { recursive: true });
      copyFileSync(path, backupPath);
    }
    return createdDirectories;
  }

  /**
   * Moves one file; a file already at the destination is replaced.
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
    return createdDirectories;
  }

  /**
   * Deletes one file.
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
      return;
    }
    rmSync(path);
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
   * Builds the command that undoes an applied import.
   *
   * @param record - what the import changed.
   * @returns the commands and the directory they run in.
   */
  buildUndo(record: IImportApplyRecord): IImportUndo {
    const { scope } = record;
    const isGitUndo = scope.isInWorkTree && !scope.isForced;
    return {
      directory: scope.rootDirectory,
      commands: isGitUndo ? this.buildGitUndo(record) : this.buildBackupUndo(record),
    };
  }

  /**
   * The git form: drop what the import staged, restore the touched files from `HEAD`, and delete
   * the files and directories it created.
   *
   * @param record - what the import changed.
   * @returns the commands.
   * @remarks The restore runs with the user's own git settings, so it applies the same line-ending
   *   conversion (`core.autocrlf`, `.gitattributes`) that produced their checkout: a CRLF checkout
   *   of an LF blob comes back as CRLF. The guard's status read trusts the index's stat cache, so it
   *   is not a byte comparison, and pinning the conversion here would write the blob's bytes instead.
   */
  private buildGitUndo(record: IImportApplyRecord): readonly string[] {
    const created = this.quoteAll(record.scope, record.createdFiles);
    const touched = this.quoteAll(record.scope, record.scope.touchedPaths);
    return [
      ...this.unstageCreated(created),
      ...(touched === ''
        ? []
        : [`git --literal-pathspecs restore --source=HEAD --staged --worktree -- ${touched}`]),
      ...(created === '' ? [] : [`git --literal-pathspecs clean -f -x -q -- ${created}`]),
      ...this.removeCreatedDirectories(record),
    ];
  }

  /**
   * The backup form: delete what the import created, copy `.stainlex/backup/` back, then delete the
   * backup and the directories the import made. Inside git it also resets the index of the paths it
   * changed.
   *
   * @param record - what the import changed.
   * @returns the commands.
   */
  private buildBackupUndo(record: IImportApplyRecord): readonly string[] {
    const { scope } = record;
    const created = this.quoteAll(scope, record.createdFiles);
    const tracked = this.quoteAll(scope, scope.trackedPaths);
    const indexCommands = scope.isInWorkTree
      ? [
          ...this.unstageCreated(created),
          ...(tracked === '' ? [] : [`git --literal-pathspecs reset -q -- ${tracked}`]),
        ]
      : [];
    const parents = [
      ...new Set(scope.touchedPaths.map((path) => this.quote(scope, dirname(path)))),
    ];
    const copies = scope.touchedPaths.map(
      (path) =>
        `cp -p -- ${this.quote(scope, this.toBackupPath(scope, path))} ${this.quote(scope, path)}`,
    );
    return [
      ...indexCommands,
      ...(created === '' ? [] : [`rm -f -- ${created}`]),
      ...(copies.length === 0 ? [] : [`mkdir -p -- ${parents.join(' ')}`, ...copies]),
      ...(scope.isForced
        ? [`rm -rf -- ${this.quote(scope, join(scope.rootDirectory, importBackupDirectory))}`]
        : []),
      ...this.removeCreatedDirectories(record),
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
    const directories = this.quoteAll(record.scope, [...record.createdDirectories].reverse());
    return directories === '' ? [] : [`rmdir -- ${directories}`];
  }

  /**
   * The command that takes created files out of the index (a `git mv` destination is staged).
   *
   * @param created - the created files, quoted, or empty.
   * @returns the command, or none.
   */
  private unstageCreated(created: string): readonly string[] {
    return created === ''
      ? []
      : [`git --literal-pathspecs rm -r -q -f --cached --ignore-unmatch -- ${created}`];
  }

  /**
   * Where `--force` keeps a touched file's copy.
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

  /**
   * Quotes a path from the root for a POSIX shell: in single quotes, each `'` written `'\''`.
   *
   * @param scope - the import's scope.
   * @param path - an absolute path.
   * @returns the quoted path.
   */
  private quote(scope: IImportApplyScope, path: string): string {
    return `'${this.toRootPath(scope, path).replaceAll("'", "'\\''")}'`;
  }

  /**
   * Quotes several paths, space-separated.
   *
   * @param scope - the import's scope.
   * @param paths - absolute paths.
   * @returns the quoted paths, or empty when there are none.
   */
  private quoteAll(scope: IImportApplyScope, paths: readonly string[]): string {
    return paths.map((path) => this.quote(scope, path)).join(' ');
  }
}
