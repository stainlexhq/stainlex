import { dirname, join } from 'node:path';

import { DomainException } from '@stainlex/diagnostics';

import { OutputPathNotOwnedException } from '../exceptions/output-path-not-owned.exception.js';
import { OutputWriteFailedException } from '../exceptions/output-write-failed.exception.js';
import type { IFileSystemEntry } from '../interfaces/i-file-system-entry.js';
import type { IOutputFile } from '../interfaces/i-output-file.js';
import type { IOwnedFileChange } from '../interfaces/i-owned-file-change.js';
import type { IPreparedOutput } from '../interfaces/i-prepared-output.js';
import type { IScaffoldRule } from '../interfaces/i-scaffold-rule.js';
import type { IScaffoldSelection } from '../interfaces/i-scaffold-selection.js';
import type { IFileSystem } from '../ports/file-system.port.js';

/** The segments a plain directory name in an owned prefix may not be. */
const forbiddenPrefixSegments: readonly string[] = ['', '.', '..'];

/**
 * Writes the part of an output path a target owns, and the scaffold files around it, into a tree
 * that is otherwise the user's (M20 D222, task 1542).
 *
 * @remarks
 * - Only the owned prefixes are checked for content the build does not write (ruling G41, per
 *   prefix): the rest of the output path, a `.git` at its root included, is the user's.
 * - A scaffold file is written only while neither it nor an equivalent exists, and is never
 *   overwritten or deleted.
 * - The commit is a per-file sync, never a directory rename, so a dev-server watcher on the tree
 *   never sees a rename (Windows EPERM/EBUSY): an unchanged file is not touched, a changed one is
 *   backed up and rewritten in place. Staging and backups live in the operating system's temp
 *   directory, never under the output path, and a failed sync puts every changed file back.
 * - The per-prefix refusal means a file under a prefix that this build does not write stops the
 *   build, so the sync never has a stale file to delete.
 */
export class OwnedOutputService {
  /**
   * @param fileSystem - the file system to read and write through.
   */
  constructor(private readonly fileSystem: IFileSystem) {}

  /**
   * Checks a writer's owned prefixes and files, sets aside the scaffold files already present, and
   * creates the staging and backup directories in the operating system's temp directory (M20
   * D222).
   *
   * @param outputPath - the output path, for messages.
   * @param rootPath - the absolute output path.
   * @param sortedFiles - the validated files.
   * @param ownedPaths - the writer's owned prefixes.
   * @returns the prepared output, its files not yet written into the staging directory.
   * @throws {OutputWriteFailedException} when an owned path is malformed, a file is neither owned
   *   nor a scaffold file, or a temporary directory cannot be created.
   * @throws {OutputPathNotOwnedException} when an owned prefix holds anything the build does not
   *   write.
   */
  async prepareOwnedOutput(
    outputPath: string,
    rootPath: string,
    sortedFiles: readonly IOutputFile[],
    ownedPaths: readonly string[],
  ): Promise<IPreparedOutput> {
    const ownedPrefixes = this.requireOwnedPrefixes(outputPath, ownedPaths);
    this.assertFilesPlaced(outputPath, sortedFiles, ownedPrefixes);
    await this.assertPrefixesOwned(outputPath, rootPath, sortedFiles, ownedPrefixes);
    const selection = await this.selectWrittenFiles(rootPath, sortedFiles);
    const temporaryPath = await this.createTemporaryDirectory(outputPath, 'stainlex-stage-');
    const backupPath = await this.createTemporaryDirectory(outputPath, 'stainlex-backup-').catch(
      async (error: unknown) => {
        await this.removeBestEffort(temporaryPath);
        throw error;
      },
    );
    return {
      outputPath,
      rootPath,
      temporaryPath,
      backupPath,
      files: selection.writtenFiles,
      ownedPaths: ownedPrefixes,
      keptScaffoldPaths: selection.keptScaffoldPaths,
    };
  }

  /**
   * Checks the writer's owned paths.
   *
   * @param outputPath - the output path, for the exception message.
   * @param ownedPaths - the writer's `ownedPaths`.
   * @returns the owned paths, unchanged.
   * @throws {OutputWriteFailedException} when one is not a relative POSIX directory prefix ending
   *   in `/`, such as `src/stainlex/`: a writer fault.
   */
  private requireOwnedPrefixes(
    outputPath: string,
    ownedPaths: readonly string[],
  ): readonly string[] {
    const malformedPrefix = ownedPaths.find((ownedPath) => !this.isDirectoryPrefix(ownedPath));
    if (malformedPrefix !== undefined) {
      throw new OutputWriteFailedException(
        outputPath,
        `the owned path '${malformedPrefix}' is not a relative POSIX directory prefix ending in '/'`,
      );
    }
    return ownedPaths;
  }

  /**
   * Checks that every file is either under an owned prefix or a scaffold file, and not both.
   *
   * @param outputPath - the output path, for the exception message.
   * @param files - the writer's files.
   * @param ownedPaths - the owned prefixes.
   * @throws {OutputWriteFailedException} naming the first misplaced file: a writer fault.
   */
  private assertFilesPlaced(
    outputPath: string,
    files: readonly IOutputFile[],
    ownedPaths: readonly string[],
  ): void {
    const misplacedFile = files.find(
      (file) => this.isOwned(file.path, ownedPaths) === (file.scaffold !== undefined),
    );
    if (misplacedFile === undefined) {
      return;
    }
    const reason =
      misplacedFile.scaffold === undefined
        ? 'is outside the owned paths and is not a scaffold file'
        : 'is a scaffold file under an owned path';
    throw new OutputWriteFailedException(outputPath, `'${misplacedFile.path}' ${reason}`);
  }

  /**
   * Refuses an owned prefix that holds anything the build's owned files do not include (ruling
   * G41, per owned prefix).
   *
   * @param outputPath - the output path, for the exception message.
   * @param rootPath - the absolute output path.
   * @param files - the files the build writes.
   * @param ownedPaths - the owned prefixes.
   * @throws {OutputPathNotOwnedException} naming the first such entry in path order, or a prefix
   *   that exists but cannot be listed as a directory.
   */
  async assertPrefixesOwned(
    outputPath: string,
    rootPath: string,
    files: readonly IOutputFile[],
    ownedPaths: readonly string[],
  ): Promise<void> {
    const ownedEntryKeys = this.listEntryKeys(files.filter((file) => file.scaffold === undefined));
    for (const ownedPath of ownedPaths) {
      const entries = await this.listPrefixEntries(outputPath, rootPath, ownedPath);
      const foreignEntry = entries.find((entry) => !ownedEntryKeys.has(this.toEntryKey(entry)));
      if (foreignEntry !== undefined) {
        throw new OutputPathNotOwnedException(
          outputPath,
          `'${foreignEntry.path}' under the owned path '${ownedPath}', which this build does not write (move or delete it)`,
        );
      }
    }
  }

  /**
   * Sets aside each scaffold file that already exists, or whose equivalent does.
   *
   * @param rootPath - the absolute output path.
   * @param files - the validated files, in path order.
   * @returns the files to write and the scaffold paths kept, both in path order.
   */
  private async selectWrittenFiles(
    rootPath: string,
    files: readonly IOutputFile[],
  ): Promise<IScaffoldSelection> {
    const writtenFiles: IOutputFile[] = [];
    const keptScaffoldPaths: string[] = [];
    for (const file of files) {
      const isKept =
        file.scaffold !== undefined &&
        (await this.isScaffoldPresent(rootPath, file.path, file.scaffold));
      if (isKept) {
        keptScaffoldPaths.push(file.path);
      } else {
        writtenFiles.push(file);
      }
    }
    return { writtenFiles, keptScaffoldPaths };
  }

  /**
   * Syncs the prepared files into the output path, file by file, then deletes the staging and
   * backup directories.
   *
   * @param prepared - what `prepare` returned, with `ownedPaths` set.
   * @param ownedPaths - the owned prefixes.
   * @throws {OutputPathNotOwnedException} when something this build does not write appeared under
   *   an owned prefix since `prepare`. Nothing is changed.
   * @throws {OutputWriteFailedException} when the file system refuses a step. Every changed file is
   *   put back; when that fails too, the message names the backup directory, which is kept.
   * @remarks
   * A scaffold file that appeared since `prepare` is the user's and is left alone.
   */
  async commitOwnedFiles(prepared: IPreparedOutput, ownedPaths: readonly string[]): Promise<void> {
    const changes: IOwnedFileChange[] = [];
    try {
      await this.assertPrefixesOwned(
        prepared.outputPath,
        prepared.rootPath,
        prepared.files,
        ownedPaths,
      );
      for (const file of prepared.files) {
        await this.syncFile(prepared, file, changes);
      }
    } catch (error) {
      throw await this.undoSync(prepared, changes, error);
    }
    await this.removeBestEffort(prepared.temporaryPath);
    await this.removeBestEffort(prepared.backupPath);
  }

  /**
   * Lists what writing the files creates: each file, and each directory that holds one.
   *
   * @param files - the files a build writes.
   * @returns the entry key of every file and directory, as {@link toEntryKey} spells it.
   */
  listEntryKeys(files: readonly IOutputFile[]): ReadonlySet<string> {
    const directoryKeys = files.flatMap((file) =>
      this.listAncestorDirectories(file.path).map((directory) => `${directory}/`),
    );
    return new Set([...files.map((file) => file.path), ...directoryKeys]);
  }

  /**
   * @param entry - a listed file or directory.
   * @returns its path, with a trailing `/` for a directory, so a file and a directory of the same
   *   name are told apart.
   */
  toEntryKey(entry: IFileSystemEntry): string {
    return entry.isDirectory ? `${entry.path}/` : entry.path;
  }

  /**
   * Writes one prepared file into the output path, unless it is unchanged or a scaffold file the
   * user has since created.
   *
   * @param prepared - the prepared output.
   * @param file - the file to sync.
   * @param changes - the changes so far; the file's is added just before it is written.
   */
  private async syncFile(
    prepared: IPreparedOutput,
    file: IOutputFile,
    changes: IOwnedFileChange[],
  ): Promise<void> {
    const segments = file.path.split('/');
    const targetPath = join(prepared.rootPath, ...segments);
    if (await this.isLeftAlone(prepared.rootPath, targetPath, file)) {
      return;
    }
    const backupFilePath = (await this.fileSystem.exists(targetPath))
      ? join(prepared.backupPath, ...segments)
      : null;
    if (backupFilePath !== null) {
      await this.fileSystem.makeDirectory(dirname(backupFilePath));
      await this.fileSystem.copyFile(targetPath, backupFilePath);
    }
    changes.push({ targetPath, backupFilePath });
    await this.fileSystem.makeDirectory(dirname(targetPath));
    // Written in place from the staged bytes, never renamed, so a file another process holds open
    // (a dev server on Windows) is still replaced.
    await this.fileSystem.writeFile(
      targetPath,
      await this.fileSystem.readFile(join(prepared.temporaryPath, ...segments)),
    );
    if (file.isExecutable === true) {
      await this.fileSystem.makeExecutable(targetPath);
    }
  }

  /**
   * Tells whether the sync leaves a file as it is: a scaffold file the user has since created, or
   * an owned file whose text is already the prepared text.
   *
   * @param rootPath - the absolute output path.
   * @param targetPath - the file's absolute path in it.
   * @param file - the prepared file.
   * @returns whether nothing is written.
   */
  private async isLeftAlone(
    rootPath: string,
    targetPath: string,
    file: IOutputFile,
  ): Promise<boolean> {
    if (file.scaffold !== undefined) {
      return this.isScaffoldPresent(rootPath, file.path, file.scaffold);
    }
    return (
      (await this.fileSystem.exists(targetPath)) &&
      (await this.fileSystem.readFile(targetPath)) === file.content
    );
  }

  /**
   * Puts back every changed file after a failed sync, deletes the staging directory, and builds the
   * exception to throw.
   *
   * @param prepared - the prepared output.
   * @param changes - the files changed before the failure, in order.
   * @param error - whatever made the sync fail.
   * @returns a `DomainException` as it is, else an `OutputWriteFailedException` keeping the
   *   failure's message; when a file cannot be put back, an `OutputWriteFailedException` naming the
   *   backup directory, which is then kept.
   */
  private async undoSync(
    prepared: IPreparedOutput,
    changes: readonly IOwnedFileChange[],
    error: unknown,
  ): Promise<DomainException> {
    const { outputPath, temporaryPath, backupPath } = prepared;
    const restoreFailure = await this.restoreChanges(changes);
    await this.removeBestEffort(temporaryPath);
    if (restoreFailure !== null) {
      return new OutputWriteFailedException(
        outputPath,
        `${this.describeError(error)}; the previous owned files could not be put back (${restoreFailure}) and are still in '${backupPath}'`,
        [backupPath, prepared.rootPath],
      );
    }
    await this.removeBestEffort(backupPath);
    if (error instanceof DomainException) {
      return error;
    }
    return new OutputWriteFailedException(outputPath, this.describeError(error), [
      temporaryPath,
      backupPath,
    ]);
  }

  /**
   * Undoes the changes, last first: a replaced file gets its backup back, a new file is deleted.
   *
   * @param changes - the changes to undo.
   * @returns `null` when all were undone, otherwise why the first that failed did.
   */
  private async restoreChanges(changes: readonly IOwnedFileChange[]): Promise<string | null> {
    for (const { targetPath, backupFilePath } of [...changes].reverse()) {
      try {
        if (backupFilePath === null) {
          await this.fileSystem.remove(targetPath);
        } else {
          await this.fileSystem.copyFile(backupFilePath, targetPath);
        }
      } catch (restoreError) {
        return this.describeError(restoreError);
      }
    }
    return null;
  }

  /**
   * Lists an owned prefix's entries, with paths relative to the output root.
   *
   * @param outputPath - the output path, for the exception message.
   * @param rootPath - the absolute output path.
   * @param ownedPath - the owned prefix.
   * @returns its entries, none when it does not exist yet.
   * @throws {OutputPathNotOwnedException} when it exists but cannot be listed as a directory.
   */
  private async listPrefixEntries(
    outputPath: string,
    rootPath: string,
    ownedPath: string,
  ): Promise<readonly IFileSystemEntry[]> {
    const prefixPath = join(rootPath, ...ownedPath.split('/'));
    if (!(await this.fileSystem.exists(prefixPath))) {
      return [];
    }
    const entries = await this.fileSystem.listEntries(prefixPath).catch((error: unknown) => {
      throw new OutputPathNotOwnedException(
        outputPath,
        `'${ownedPath}', which is not a directory stainlex can list (${this.describeError(error)})`,
      );
    });
    return entries.map((entry) => ({ ...entry, path: `${ownedPath}${entry.path}` }));
  }

  /**
   * @param rootPath - the absolute output path.
   * @param path - the scaffold file's path.
   * @param rule - its scaffold rule.
   * @returns whether the file or any equivalent the rule names exists.
   */
  private async isScaffoldPresent(
    rootPath: string,
    path: string,
    rule: IScaffoldRule,
  ): Promise<boolean> {
    for (const candidate of [path, ...rule.presentWhenAnyOf]) {
      if (await this.fileSystem.exists(join(rootPath, ...candidate.split('/')))) {
        return true;
      }
    }
    return false;
  }

  /**
   * @param path - a relative POSIX file path.
   * @param ownedPaths - the owned prefixes.
   * @returns whether the path sits under one of them.
   */
  private isOwned(path: string, ownedPaths: readonly string[]): boolean {
    return ownedPaths.some((ownedPath) => path.startsWith(ownedPath));
  }

  /**
   * @param ownedPath - a declared owned path.
   * @returns whether it is one or more plain directory names, each followed by `/`.
   */
  private isDirectoryPrefix(ownedPath: string): boolean {
    const segments = ownedPath.split('/');
    const directorySegments = segments.slice(0, -1);
    return (
      segments.at(-1) === '' &&
      directorySegments.length > 0 &&
      directorySegments.every(
        (segment) => !forbiddenPrefixSegments.includes(segment) && !/[\\:]/.test(segment),
      )
    );
  }

  /**
   * @param path - a relative POSIX file path, such as `src/core/error.ts`.
   * @returns the directories it sits in, outermost first: `src`, `src/core`.
   */
  private listAncestorDirectories(path: string): readonly string[] {
    const segments = path.split('/').slice(0, -1);
    return segments.map((_, index) => segments.slice(0, index + 1).join('/'));
  }

  /**
   * Creates a staging or backup directory in the operating system's temp directory.
   *
   * @param outputPath - the output path, for the exception message.
   * @param prefix - the start of the directory's name.
   * @returns its absolute path.
   * @throws {OutputWriteFailedException} when it cannot be created.
   */
  private createTemporaryDirectory(outputPath: string, prefix: string): Promise<string> {
    return this.fileSystem.createTemporaryDirectory(prefix).catch((error: unknown) => {
      throw new OutputWriteFailedException(
        outputPath,
        `cannot create a temporary directory: ${this.describeError(error)}`,
      );
    });
  }

  /**
   * Deletes a path and never throws: the sync has committed, so a leftover is only clutter in the
   * temp directory.
   *
   * @param path - what to delete.
   */
  private async removeBestEffort(path: string): Promise<void> {
    await this.fileSystem.remove(path).catch(() => undefined);
  }

  /**
   * @param error - whatever was thrown.
   * @returns its message when it is an `Error`, otherwise its string form.
   */
  private describeError(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }
}
