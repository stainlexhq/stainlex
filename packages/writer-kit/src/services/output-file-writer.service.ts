import { dirname, join, posix, resolve } from 'node:path';

import { DomainException } from '@stainlex/diagnostics';

import { compareByPath, toLfText } from '../constants/output-text.constant.js';
import { isScriptOutput } from '../constants/script-output.constant.js';
import { OutputPathNotOwnedException } from '../exceptions/output-path-not-owned.exception.js';
import { OutputWriteFailedException } from '../exceptions/output-write-failed.exception.js';
import type { IOutputFile } from '../interfaces/i-output-file.js';
import type { IOutputPathContent } from '../interfaces/i-output-path-content.js';
import type { IOwnedOutputParts } from '../interfaces/i-owned-output-parts.js';
import type { IPreparedOutput } from '../interfaces/i-prepared-output.js';
import { createOwnedOutputParts } from '../owned-output.module.js';
import type { IFileSystem } from '../ports/file-system.port.js';
import type { IRandom } from '../ports/random.port.js';

/** Radix and width of the random suffix that names the temporary and backup directories. */
const suffixRadix = 36;
const suffixLength = 8;

/** A Windows drive prefix such as `C:`, which `posix.isAbsolute` does not recognise. */
const windowsDrivePattern = /^[A-Za-z]:/;

/** The entry that makes a directory a Git repository or worktree: a directory, or a file. */
const gitEntryName = '.git';

/**
 * Commits a target's files to its `output_path` all at once, or not at all.
 *
 * @remarks
 * The files are written into a sibling `<output_path>.stainlex-tmp-<random>` directory and then
 * renamed over the output path, so a failure at any point leaves the previous output exactly as it
 * was and no partial directory behind ("a partial write when a target fails", architecture-v2).
 * The directory is a sibling so the rename stays on one volume, where it is atomic.
 *
 * The write is in two steps, `prepare` and then `commit` or `discard`, so the caller can run the
 * target's lint and test steps inside the prepared directory and replace the output path only when
 * they pass. `commit` first deletes anything those steps left behind, so only the prepared files
 * are committed. `writeAtomically` is both steps with nothing in between.
 *
 * An output path that already holds anything this build would not write, a `.git` entry above
 * all, is refused before anything is written and again just before the swap, because the swap
 * replaces the whole directory (ruling G41). An unchanged rebuild into a directory a build wrote
 * holds only files the build writes again, so it goes ahead. So does one over what the target's
 * own scripts left there (`ITargetWriter.listScriptOutputs`), which the swap removes.
 *
 * This is the only place a POSIX output path becomes an operating-system path, and the only place
 * line endings are enforced: every `\r\n` or lone `\r` becomes `\n` and a non-empty file ends in a
 * newline, so output bytes do not depend on the machine (P3); only a copy of the user's own file
 * (`IOutputFile.isVerbatim`) is left as it is. Files are written sequentially in code-unit path order, so even a failure part-way
 * through is reproducible.
 *
 * A writer with `ownedPaths` set (M20's docs site) owns only those prefixes of a tree that is
 * otherwise the user's: `OwnedOutputService` stages its files in the operating system's temp
 * directory and commits them as a per-file sync, and writes each scaffold file only while it is
 * absent (M20 D222, task 1542).
 */
export class OutputFileWriterService {
  private readonly ownedOutput: IOwnedOutputParts;

  /**
   * @param fileSystem - the file system to write through.
   * @param random - names the temporary directory. It never influences output bytes.
   */
  constructor(
    private readonly fileSystem: IFileSystem,
    private readonly random: IRandom,
  ) {
    this.ownedOutput = createOwnedOutputParts(fileSystem);
  }

  /**
   * Writes the files to the output path, replacing whatever it held.
   *
   * @param outputPath - the directory to write the SDK into. Created, with its parents, when absent.
   * @param files - the SDK's files, with POSIX paths relative to `outputPath`, in any order.
   * @throws {OutputWriteFailedException} when a path is absolute, escapes the output root or repeats,
   *   or when the file system refuses a step. The output path is then unchanged.
   * @throws {OutputPathNotOwnedException} when the output path holds anything this build would not
   *   write. The output path is then unchanged.
   */
  async writeAtomically(outputPath: string, files: readonly IOutputFile[]): Promise<void> {
    await this.commit(await this.prepare(outputPath, files));
  }

  /**
   * Writes the files into a new temporary sibling of the output path, leaving the output path as
   * it is.
   *
   * @param outputPath - the directory the files will be committed to.
   * @param files - the SDK's files, with POSIX paths relative to `outputPath`, in any order.
   * @param ownedPaths - the writer's `ownedPaths`: `null` when it owns the whole output path, else
   *   the POSIX prefixes it owns, each ending in `/`.
   * @param scriptOutputs - the writer's `listScriptOutputs`: what may lie in the output path beside the
   *   files. Read only when `ownedPaths` is `null`.
   * @returns the prepared output, whose `temporaryPath` holds the files.
   * @throws {OutputWriteFailedException} when a path is absolute, escapes the output root or repeats,
   *   when a file of a writer with owned paths is neither owned nor a scaffold file, or when the
   *   file system refuses a step. No temporary directory is left behind.
   * @throws {OutputPathNotOwnedException} when the output path, or with owned paths an owned
   *   prefix, holds anything these files do not include. Nothing is written.
   */
  async prepare(
    outputPath: string,
    files: readonly IOutputFile[],
    ownedPaths: readonly string[] | null = null,
    scriptOutputs: readonly string[] = [],
  ): Promise<IPreparedOutput> {
    const sortedFiles = this.requireSafeSortedFiles(outputPath, files);
    const rootPath = resolve(outputPath);
    const prepared =
      ownedPaths === null
        ? await this.prepareWholeOutput(outputPath, rootPath, sortedFiles, scriptOutputs)
        : await this.ownedOutput.ownedOutputService.prepareOwnedOutput(
            outputPath,
            rootPath,
            sortedFiles,
            ownedPaths,
          );
    try {
      await this.writeFiles(prepared.temporaryPath, prepared.files);
    } catch (error) {
      throw await this.abandonTemporaryDirectory(prepared, error);
    }
    return prepared;
  }

  /**
   * Checks a whole output path and names its sibling staging and backup directories, creating the
   * staging one.
   *
   * @param outputPath - the output path, for messages.
   * @param rootPath - the absolute output path.
   * @param sortedFiles - the validated files.
   * @param scriptOutputs - what the target's scripts may have left there.
   * @returns the prepared output, its files not yet written.
   */
  private async prepareWholeOutput(
    outputPath: string,
    rootPath: string,
    sortedFiles: readonly IOutputFile[],
    scriptOutputs: readonly string[],
  ): Promise<IPreparedOutput> {
    await this.assertOutputPathOwned({ outputPath, rootPath, files: sortedFiles, scriptOutputs });
    const suffix = this.nextSuffix();
    const temporaryPath = `${rootPath}.stainlex-tmp-${suffix}`;
    await this.createTemporaryDirectory(outputPath, temporaryPath);
    return {
      outputPath,
      rootPath,
      temporaryPath,
      backupPath: `${rootPath}.stainlex-old-${suffix}`,
      files: sortedFiles,
      ownedPaths: null,
      scriptOutputs,
      keptScaffolds: [],
      halfWrittenScaffoldPaths: [],
    };
  }

  /**
   * Replaces the output path with the prepared files, and only them.
   *
   * @param prepared - what `prepare` returned.
   * @throws {OutputWriteFailedException} when the file system refuses a step. The output path is
   *   then unchanged and the temporary directory is gone.
   * @throws {OutputPathNotOwnedException} when something this build would not write appeared in
   *   the output path since `prepare`. The output path is then unchanged and the temporary
   *   directory is gone.
   * @remarks
   * Anything in the temporary directory that `prepare` did not write, such as a build-info file,
   * a cache or a mock server's log left by a check, is deleted before the swap. With owned paths
   * the commit is `OwnedFileSyncService`'s per-file sync instead, which puts back every changed file
   * on failure.
   */
  async commit(prepared: IPreparedOutput): Promise<void> {
    if (prepared.ownedPaths !== null) {
      await this.ownedOutput.ownedFileSyncService.commitOwnedFiles(prepared, prepared.ownedPaths);
      return;
    }
    try {
      await this.assertOutputPathOwned(prepared);
      await this.removeUnpreparedEntries(prepared);
      await this.swapIn(
        prepared.outputPath,
        prepared.rootPath,
        prepared.temporaryPath,
        prepared.backupPath,
      );
    } catch (error) {
      throw await this.abandonTemporaryDirectory(prepared, error);
    }
  }

  /**
   * Deletes the prepared files, leaving the output path as it is.
   *
   * @param prepared - what `prepare` returned.
   * @throws {OutputWriteFailedException} naming the temporary directory when it cannot be deleted,
   *   so a leftover is never silent.
   */
  async discard(prepared: IPreparedOutput): Promise<void> {
    if (prepared.ownedPaths !== null) {
      await this.removeBestEffort(prepared.backupPath);
    }
    const cleanupFailure = await this.removeBestEffort(prepared.temporaryPath);
    if (cleanupFailure !== null) {
      throw new OutputWriteFailedException(
        prepared.outputPath,
        `the temporary directory '${prepared.temporaryPath}' could not be deleted (${cleanupFailure})`,
        [prepared.temporaryPath],
      );
    }
  }

  /**
   * Refuses an output path that holds anything the given files do not include (ruling G41), except
   * what the target's own scripts left there.
   *
   * @param content - the output path, the files the build writes and the scripts' outputs.
   * @throws {OutputPathNotOwnedException} naming a `.git` entry first, then the first other entry
   *   in path order that is neither one of the files nor a directory holding one. An output path
   *   that exists but cannot be listed as a directory is refused too.
   * @remarks
   * There is no ownership marker file: the build's own file set is the test, so an output path
   * written by an earlier build of the same inputs passes, and a hand-written file, a Git
   * repository or any other content stops the build before it is deleted (P5).
   */
  private async assertOutputPathOwned(content: IOutputPathContent): Promise<void> {
    const { outputPath, rootPath, files, scriptOutputs } = content;
    if (!(await this.fileSystem.exists(rootPath))) {
      return;
    }
    const entries = await this.fileSystem.listEntries(rootPath).catch((error: unknown) => {
      throw new OutputPathNotOwnedException(
        outputPath,
        `something that is not a directory stainlex can list (${this.describeError(error)})`,
      );
    });
    if (entries.some((entry) => entry.path === gitEntryName)) {
      throw new OutputPathNotOwnedException(outputPath, `'${gitEntryName}', a Git repository`);
    }
    const { ownedOutputService } = this.ownedOutput;
    const preparedEntryKeys = ownedOutputService.listEntryKeys(files);
    const foreignEntry = entries.find(
      (entry) =>
        !preparedEntryKeys.has(ownedOutputService.toEntryKey(entry)) &&
        !isScriptOutput(entry.path, scriptOutputs),
    );
    if (foreignEntry !== undefined) {
      throw new OutputPathNotOwnedException(
        outputPath,
        `'${foreignEntry.path}', which this build does not write`,
      );
    }
  }

  /**
   * Deletes every file and directory in the temporary directory that `prepare` did not write.
   *
   * @param prepared - the prepared output.
   */
  private async removeUnpreparedEntries(prepared: IPreparedOutput): Promise<void> {
    const { ownedOutputService } = this.ownedOutput;
    const preparedEntryKeys = ownedOutputService.listEntryKeys(prepared.files);
    const removedDirectories: string[] = [];
    for (const entry of await this.fileSystem.listEntries(prepared.temporaryPath)) {
      const isPrepared = preparedEntryKeys.has(ownedOutputService.toEntryKey(entry));
      const isInsideRemoved = removedDirectories.some((directory) =>
        entry.path.startsWith(`${directory}/`),
      );
      if (!isPrepared && !isInsideRemoved) {
        await this.fileSystem.remove(join(prepared.temporaryPath, ...entry.path.split('/')));
        removedDirectories.push(entry.path);
      }
    }
  }

  /**
   * Validates every path, normalises every file and sorts them, before anything touches the disk.
   *
   * @param outputPath - the output path, for the exception message.
   * @param files - the files as the writer produced them.
   * @returns new files with normalised paths and content, sorted by path in code-unit order.
   */
  private requireSafeSortedFiles(
    outputPath: string,
    files: readonly IOutputFile[],
  ): readonly IOutputFile[] {
    const seenPaths = new Set<string>();
    const safeFiles = files.map((file) => {
      const path = this.requireRelativePosixPath(outputPath, file.path);
      if (seenPaths.has(path)) {
        throw new OutputWriteFailedException(outputPath, `'${path}' is produced more than once`);
      }
      seenPaths.add(path);
      const safeFile: IOutputFile = {
        path,
        content: file.isVerbatim === true ? file.content : this.normaliseContent(file.content),
        ...(file.isExecutable === true ? { isExecutable: true } : {}),
        ...(file.scaffold === undefined ? {} : { scaffold: file.scaffold }),
      };
      return safeFile;
    });
    return safeFiles.sort(compareByPath);
  }

  /**
   * Rejects a path that is not a plain relative POSIX path inside the output root.
   *
   * @param outputPath - the output path, for the exception message.
   * @param path - the path a writer gave a file.
   * @returns the path normalised, so `a/./b.ts` and `a/b.ts` are recognised as one file.
   */
  private requireRelativePosixPath(outputPath: string, path: string): string {
    const normalised = posix.normalize(path);
    const escapesRoot = normalised === '.' || normalised === '..' || normalised.startsWith('../');
    if (this.isMalformedPath(path) || escapesRoot) {
      throw new OutputWriteFailedException(
        outputPath,
        `'${path}' is not a relative POSIX file path inside the output root`,
      );
    }
    return normalised;
  }

  /**
   * Says whether a path is empty, names a directory, or is not POSIX-relative in form.
   *
   * @param path - the path a writer gave a file.
   * @returns `true` for an empty path, a trailing slash, a backslash, or an absolute path (POSIX or
   *   Windows drive).
   */
  private isMalformedPath(path: string): boolean {
    return (
      path === '' ||
      path.includes('\\') ||
      path.endsWith('/') ||
      posix.isAbsolute(path) ||
      windowsDrivePattern.test(path)
    );
  }

  /**
   * Enforces LF line endings and a final newline, and changes nothing else.
   *
   * @param content - the file text as produced.
   * @returns the text with `\r\n` and lone `\r` as `\n`. A non-empty file gains one `\n` only when it
   *   does not already end in one, and an empty file stays empty.
   * @remarks
   * Trailing blank lines are kept: they are content the target writer chose, and dropping them would
   * change bytes the writer did not ask to change.
   */
  private normaliseContent(content: string): string {
    const lfContent = toLfText(content);
    if (lfContent === '' || lfContent.endsWith('\n')) {
      return lfContent;
    }
    return `${lfContent}\n`;
  }

  /**
   * Derives the temporary-directory suffix from the random port.
   *
   * @returns a fixed-width base-36 string.
   */
  private nextSuffix(): string {
    const value = Math.floor(this.random.nextFloat() * suffixRadix ** suffixLength);
    return value.toString(suffixRadix).padStart(suffixLength, '0');
  }

  /**
   * Writes every file into the temporary directory, in order.
   *
   * @param temporaryPath - the directory to fill, which already exists.
   * @param sortedFiles - the validated, normalised files.
   */
  private async writeFiles(
    temporaryPath: string,
    sortedFiles: readonly IOutputFile[],
  ): Promise<void> {
    const createdDirectories = new Set<string>([temporaryPath]);
    for (const file of sortedFiles) {
      const filePath = join(temporaryPath, ...file.path.split('/'));
      const directory = dirname(filePath);
      if (!createdDirectories.has(directory)) {
        await this.fileSystem.makeDirectory(directory);
        createdDirectories.add(directory);
      }
      await this.fileSystem.writeFile(filePath, file.content);
      if (file.isExecutable === true) {
        await this.fileSystem.makeExecutable(filePath);
      }
    }
  }

  /**
   * Creates the temporary directory, which must be new.
   *
   * @param outputPath - the output path, for the exception message.
   * @param temporaryPath - the directory to create beside the output path.
   * @throws {OutputWriteFailedException} when the directory already exists, or cannot be created.
   * @remarks
   * Exclusive, because with a deterministic `IRandom` a leftover directory from a crashed run has
   * the same name, and merging into it would put that run's stale files in the new SDK. A directory
   * this run did not create is never deleted, so nothing is cleaned up on this failure.
   */
  private async createTemporaryDirectory(outputPath: string, temporaryPath: string): Promise<void> {
    try {
      await this.fileSystem.makeDirectory(dirname(temporaryPath));
      await this.fileSystem.createExclusiveDirectory(temporaryPath);
    } catch (error) {
      throw new OutputWriteFailedException(
        outputPath,
        `cannot create the temporary directory '${temporaryPath}' (it must not already exist; delete a leftover from an earlier run by hand): ${this.describeError(error)}`,
        [temporaryPath, dirname(temporaryPath)],
      );
    }
  }

  /**
   * Renames the finished directory over the output path.
   *
   * @param outputPath - the output path, for the exception message.
   * @param rootPath - the absolute output path.
   * @param temporaryPath - the finished directory.
   * @param backupPath - where the previous output waits during the swap.
   * @throws {OutputWriteFailedException} naming `backupPath` when the previous output could not be
   *   put back, and any file-system error otherwise.
   * @remarks
   * A non-empty directory cannot be renamed over, so the previous output is moved aside first. If
   * the second rename fails, the previous output is moved back. Once the new output is in place the
   * write has committed, so deleting the backup is best effort: a committed write never surfaces
   * as a failure, and a leftover backup is only clutter.
   */
  private async swapIn(
    outputPath: string,
    rootPath: string,
    temporaryPath: string,
    backupPath: string,
  ): Promise<void> {
    if (!(await this.fileSystem.exists(rootPath))) {
      await this.fileSystem.rename(temporaryPath, rootPath);
      return;
    }
    await this.fileSystem.rename(rootPath, backupPath);
    try {
      await this.fileSystem.rename(temporaryPath, rootPath);
    } catch (error) {
      await this.restorePreviousOutput(outputPath, rootPath, backupPath, error);
      throw error;
    }
    await this.removeBestEffort(backupPath);
  }

  /**
   * Moves the previous output back after a failed swap.
   *
   * @param outputPath - the output path, for the exception message.
   * @param rootPath - the absolute output path.
   * @param backupPath - where the previous output is waiting.
   * @param swapError - why the swap failed.
   * @throws {OutputWriteFailedException} when the restore itself fails, telling the user where the
   *   previous output is. When the restore works, nothing is thrown and the caller rethrows the swap
   *   error.
   */
  private async restorePreviousOutput(
    outputPath: string,
    rootPath: string,
    backupPath: string,
    swapError: unknown,
  ): Promise<void> {
    try {
      await this.fileSystem.rename(backupPath, rootPath);
    } catch (restoreError) {
      throw new OutputWriteFailedException(
        outputPath,
        `${this.describeError(swapError)}; the previous output could not be put back (${this.describeError(restoreError)}) and is still at '${backupPath}'`,
        [backupPath, rootPath],
      );
    }
  }

  /**
   * Deletes the temporary directory this run created, and builds the exception to throw.
   *
   * @param prepared - the output being written: its output path for the message, the temporary
   *   directory this run created, and the backup path a failed swap may name.
   * @param error - whatever made the write fail.
   * @returns the exception to throw. A deliberate failure (a `DomainException`) is returned as it
   *   is; anything else becomes an `OutputWriteFailedException` that keeps the original failure in
   *   its message, with a failed cleanup added to it rather than replacing it. It reports the
   *   temporary and backup paths, which a wrapped file-system error may name.
   */
  private async abandonTemporaryDirectory(
    prepared: IPreparedOutput,
    error: unknown,
  ): Promise<DomainException> {
    const { outputPath, temporaryPath, backupPath } = prepared;
    if (prepared.ownedPaths !== null) {
      // An owned output's backup directory is its own, in the temp directory, and still empty.
      await this.removeBestEffort(backupPath);
    }
    const cleanupFailure = await this.removeBestEffort(temporaryPath);
    if (error instanceof DomainException) {
      return error;
    }
    const cleanupNote =
      cleanupFailure === null
        ? ''
        : `; the temporary directory '${temporaryPath}' could not be deleted (${cleanupFailure})`;
    return new OutputWriteFailedException(
      outputPath,
      `${this.describeError(error)}${cleanupNote}`,
      [temporaryPath, backupPath],
    );
  }

  /**
   * Deletes a path and never throws.
   *
   * @param path - what to delete.
   * @returns `null` when it was deleted, otherwise the reason it was not.
   */
  private async removeBestEffort(path: string): Promise<string | null> {
    try {
      await this.fileSystem.remove(path);
      return null;
    } catch (error) {
      return this.describeError(error);
    }
  }

  /**
   * @param error - whatever was thrown.
   * @returns its message when it is an `Error`, otherwise its string form.
   */
  private describeError(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }
}
