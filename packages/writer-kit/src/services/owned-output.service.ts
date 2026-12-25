import { join } from 'node:path';

import { compareByPath, toLfText } from '../constants/output-text.constant.js';
import { OutputPathNotOwnedException } from '../exceptions/output-path-not-owned.exception.js';
import { OutputWriteFailedException } from '../exceptions/output-write-failed.exception.js';
import type { IFileSystemEntry } from '../interfaces/i-file-system-entry.js';
import type { IOutputFile } from '../interfaces/i-output-file.js';
import type { IOutputLocation } from '../interfaces/i-output-location.js';
import type { IOwnedCleanup } from '../interfaces/i-owned-cleanup.js';
import type { IPreparedOutput } from '../interfaces/i-prepared-output.js';
import type { IScaffoldRule } from '../interfaces/i-scaffold-rule.js';
import type { IScaffoldSelection } from '../interfaces/i-scaffold-selection.js';
import type { IFileSystem } from '../ports/file-system.port.js';
import type { OwnedFileRecordService } from './owned-file-record.service.js';
import type { OwnedPathGuardService } from './owned-path-guard.service.js';

/** The segments a plain directory name in an owned prefix may not be. */
const forbiddenPrefixSegments: readonly string[] = ['', '.', '..'];

/**
 * Prepares the part of an output path a target owns, and the scaffold files around it, in a tree that
 * is otherwise the user's (M20 D222, task 1542). `OwnedFileSyncService` commits it.
 *
 * @remarks
 * - Only the owned prefixes are checked for content the build does not write (ruling G41, per
 *   prefix): the rest of the output path, a `.git` at its root included, is the user's.
 * - A scaffold file is written only while neither it nor an equivalent exists, and is never
 *   overwritten or deleted.
 * - Each prefix keeps a record of the files the build wrote (ruling R38). With one, a file it lists
 *   that is unchanged is stainlex's: replaced, or deleted when this build no longer writes it. A file
 *   that already has the text about to be written is stainlex's too, which is what a crash leaves.
 *   Anything else, an edited file above all, is refused. With no record, as in a site from before
 *   it, a file this build writes is replaced and any other is refused.
 * - Staging and backups live in the operating system's temp directory, never under the output path.
 */
export class OwnedOutputService {
  /**
   * @param fileSystem - the file system to read and write through.
   * @param ownedFileRecordService - builds and reads each prefix's record.
   * @param ownedPathGuardService - refuses links and prefixes outside the output path.
   */
  constructor(
    private readonly fileSystem: IFileSystem,
    private readonly ownedFileRecordService: OwnedFileRecordService,
    private readonly ownedPathGuardService: OwnedPathGuardService,
  ) {}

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
   * @throws {OutputPathNotOwnedException} when an owned prefix holds a link or anything that is not
   *   stainlex's (`planCleanup`).
   */
  async prepareOwnedOutput(
    outputPath: string,
    rootPath: string,
    sortedFiles: readonly IOutputFile[],
    ownedPaths: readonly string[],
  ): Promise<IPreparedOutput> {
    const ownedPrefixes = this.requireOwnedPrefixes(outputPath, ownedPaths);
    this.assertFilesPlaced(outputPath, sortedFiles, ownedPrefixes);
    const location: IOutputLocation = { outputPath, rootPath };
    const files = this.addRecords(sortedFiles, ownedPrefixes);
    await this.planCleanup(location, files, ownedPrefixes);
    const selection = await this.selectWrittenFiles(location, files);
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
   * @throws {OutputWriteFailedException} naming the first misplaced file, or a prefix's record, which
   *   no writer produces: a writer fault.
   */
  private assertFilesPlaced(
    outputPath: string,
    files: readonly IOutputFile[],
    ownedPaths: readonly string[],
  ): void {
    const recordPaths = ownedPaths.map((path) => this.ownedFileRecordService.toRecordPath(path));
    const recordFile = files.find(({ path }) => recordPaths.includes(path));
    if (recordFile !== undefined) {
      throw new OutputWriteFailedException(
        outputPath,
        `'${recordFile.path}' is the file record, which only the output writer writes`,
      );
    }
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

  /** Adds each prefix's record to the files, unless the build writes nothing under it. */
  private addRecords(
    files: readonly IOutputFile[],
    ownedPaths: readonly string[],
  ): readonly IOutputFile[] {
    const records = ownedPaths
      .filter((ownedPath) => files.some(({ path }) => path.startsWith(ownedPath)))
      .map((ownedPath) => this.ownedFileRecordService.buildRecord(ownedPath, files));
    return [...files, ...records].sort(compareByPath);
  }

  /**
   * Checks what the owned prefixes hold (ruling G41, per owned prefix) and finds the leftovers of an
   * earlier build.
   *
   * @param location - the output path.
   * @param files - the files the build writes, the records included.
   * @param ownedPaths - the owned prefixes.
   * @returns what the sync removes before it writes.
   * @throws {OutputPathNotOwnedException} naming the first link, or else the first file that is not
   *   stainlex's, with what to do about it; or a prefix that cannot be listed or a record that cannot
   *   be read.
   */
  async planCleanup(
    location: IOutputLocation,
    files: readonly IOutputFile[],
    ownedPaths: readonly string[],
  ): Promise<IOwnedCleanup> {
    const ownedFiles = files.filter(({ scaffold }) => scaffold === undefined);
    const entryKeys = this.listEntryKeys(ownedFiles);
    const filePaths: string[] = [];
    const directoryPaths: string[] = [];
    for (const ownedPath of ownedPaths) {
      const entries = await this.listPrefixEntries(location, ownedPath);
      const unwrittenEntries = entries.filter((entry) => !entryKeys.has(this.toEntryKey(entry)));
      await this.assertFilesOwned(location, ownedPath, entries, ownedFiles);
      filePaths.push(
        ...unwrittenEntries.filter((entry) => !entry.isDirectory).map(({ path }) => path),
      );
      // An empty directory holds nothing of the user's, and Git does not keep one.
      directoryPaths.push(
        ...unwrittenEntries.filter((entry) => entry.isDirectory).map(({ path }) => path),
      );
    }
    return { filePaths, directoryPaths };
  }

  /**
   * Refuses the first file under a prefix that is not stainlex's.
   *
   * @param location - the output path.
   * @param ownedPath - the owned prefix.
   * @param entries - what the prefix holds, with no link.
   * @param ownedFiles - the files the build writes under any prefix.
   */
  private async assertFilesOwned(
    location: IOutputLocation,
    ownedPath: string,
    entries: readonly IFileSystemEntry[],
    ownedFiles: readonly IOutputFile[],
  ): Promise<void> {
    const record = await this.ownedFileRecordService.readRecord(location, ownedPath);
    const recordPath = this.ownedFileRecordService.toRecordPath(ownedPath);
    const contentByPath = new Map(ownedFiles.map(({ path, content }) => [path, content]));
    for (const { path } of entries.filter((entry) => !entry.isDirectory)) {
      const content = contentByPath.get(path);
      const isReplacedAsBefore = record === null && content !== undefined;
      if (path === recordPath || isReplacedAsBefore) {
        continue;
      }
      const text = await this.fileSystem.readFile(join(location.rootPath, ...path.split('/')));
      const listedHash = record && this.ownedFileRecordService.findHash(record, path);
      if (toLfText(text) !== content && listedHash !== this.ownedFileRecordService.hashText(text)) {
        throw this.refuseFile(location, ownedPath, path, listedHash !== null);
      }
    }
  }

  /** Builds the refusal of a file: one the record lists was edited, any other is not stainlex's. */
  private refuseFile(
    location: IOutputLocation,
    ownedPath: string,
    path: string,
    isListed: boolean,
  ): OutputPathNotOwnedException {
    return isListed
      ? new OutputPathNotOwnedException(
          location.outputPath,
          `'${path}', which was edited after stainlex wrote it`,
          `Keep your change outside '${ownedPath}', delete the file and build again. If a formatter changed it, exclude '${ownedPath}' from the formatter.`,
        )
      : new OutputPathNotOwnedException(
          location.outputPath,
          `'${path}', which stainlex did not write`,
          `Move it out of '${ownedPath}', which stainlex owns, or delete it, then build again.`,
        );
  }

  /**
   * Sets aside each scaffold file that already exists, or whose equivalent does.
   *
   * @param location - the output path.
   * @param files - the validated files, in path order.
   * @returns the files to write and the scaffold paths kept, both in path order.
   */
  private async selectWrittenFiles(
    location: IOutputLocation,
    files: readonly IOutputFile[],
  ): Promise<IScaffoldSelection> {
    const writtenFiles: IOutputFile[] = [];
    const keptScaffoldPaths: string[] = [];
    for (const file of files) {
      const isKept =
        file.scaffold !== undefined &&
        (await this.isScaffoldKept(location, file.path, file.scaffold));
      if (isKept) {
        keptScaffoldPaths.push(file.path);
      } else {
        writtenFiles.push(file);
      }
    }
    return { writtenFiles, keptScaffoldPaths };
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
   * Lists an owned prefix's entries, with paths relative to the output root.
   *
   * @param location - the output path.
   * @param ownedPath - the owned prefix.
   * @returns its entries, none when it does not exist yet.
   * @throws {OutputPathNotOwnedException} when it holds a link, is one or is outside the output path,
   *   or exists but cannot be listed as a directory.
   */
  private async listPrefixEntries(
    location: IOutputLocation,
    ownedPath: string,
  ): Promise<readonly IFileSystemEntry[]> {
    await this.ownedPathGuardService.assertPrefixReachable(location, ownedPath);
    const prefixPath = join(location.rootPath, ...ownedPath.split('/'));
    if (!(await this.fileSystem.exists(prefixPath))) {
      return [];
    }
    const entries = await this.fileSystem.listEntries(prefixPath).catch((error: unknown) => {
      throw new OutputPathNotOwnedException(
        location.outputPath,
        `'${ownedPath}', which is not a directory stainlex can list (${this.describeError(error)})`,
        'stainlex needs a folder of its own there. Move or delete what is there, then build again.',
      );
    });
    const linkedEntry = entries.find(({ isLink }) => isLink);
    if (linkedEntry !== undefined) {
      throw this.ownedPathGuardService.refuseLink(location, `${ownedPath}${linkedEntry.path}`);
    }
    return entries.map((entry) => ({ ...entry, path: `${ownedPath}${entry.path}` }));
  }

  /**
   * Tells whether a scaffold file is left to the user.
   *
   * @param location - the output path.
   * @param path - the scaffold file's path.
   * @param rule - its scaffold rule.
   * @returns whether anything, a dangling link included, is at its path or at an equivalent's, or
   *   whether a link would take the file outside the output path.
   */
  async isScaffoldKept(
    location: IOutputLocation,
    path: string,
    rule: IScaffoldRule,
  ): Promise<boolean> {
    for (const candidate of [path, ...rule.presentWhenAnyOf]) {
      const candidatePath = join(location.rootPath, ...candidate.split('/'));
      if ((await this.fileSystem.readEntryKind(candidatePath)) !== null) {
        return true;
      }
    }
    return !(await this.ownedPathGuardService.isInsideOutput(location, path));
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
   * Deletes a temporary directory and never throws: a leftover is only clutter.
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
