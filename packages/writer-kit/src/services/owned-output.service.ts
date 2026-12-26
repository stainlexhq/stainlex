import { join } from 'node:path';

import { compareByPath, toLfText } from '../constants/output-text.constant.js';
import { FileSystemEntryKind } from '../enums/file-system-entry-kind.enum.js';
import { OutputPathNotOwnedException } from '../exceptions/output-path-not-owned.exception.js';
import { OutputWriteFailedException } from '../exceptions/output-write-failed.exception.js';
import type { IFileSystemEntry } from '../interfaces/i-file-system-entry.js';
import type { IKeptScaffold } from '../interfaces/i-kept-scaffold.js';
import type { IOutputFile } from '../interfaces/i-output-file.js';
import type { IOutputLocation } from '../interfaces/i-output-location.js';
import type { IOwnedCleanup } from '../interfaces/i-owned-cleanup.js';
import type { IPreparedOutput } from '../interfaces/i-prepared-output.js';
import type { IScaffoldRule } from '../interfaces/i-scaffold-rule.js';
import type { IScaffoldSelection } from '../interfaces/i-scaffold-selection.js';
import type { IFileSystem } from '../ports/file-system.port.js';
import type { OwnedFileRecordService } from './owned-file-record.service.js';
import type { OwnedPathGuardService } from './owned-path-guard.service.js';
import type { OwnedPrefixCheckService } from './owned-prefix-check.service.js';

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
 *   overwritten or deleted. One the record lists that is gone was deleted by the user, and stays so
 *   (ruling R64).
 * - Each prefix keeps a record of the files the build wrote (ruling R38). A file it lists that is
 *   unchanged is stainlex's: replaced, or deleted when this build no longer writes it. A file that
 *   already has the text about to be written is stainlex's too, which is what a crash leaves.
 *   Anything else is refused (`OwnedPrefixCheckService`), and with no record nothing is listed.
 * - A scaffold file is the user's from the moment it exists. One cut short by a crash of the first
 *   build therefore stays, and is reported (`halfWrittenScaffoldPaths`). A later stainlex version that
 *   adds a scaffold file and crashes inside that one write is not noticed: the record is there.
 * - Staging and backups live in the operating system's temp directory, never under the output path.
 */
export class OwnedOutputService {
  /**
   * @param fileSystem - the file system to read and write through.
   * @param ownedFileRecordService - builds and reads each prefix's record.
   * @param ownedPathGuardService - refuses links and prefixes outside the output path.
   * @param ownedPrefixCheckService - refuses files that may be the user's.
   */
  constructor(
    private readonly fileSystem: IFileSystem,
    private readonly ownedFileRecordService: OwnedFileRecordService,
    private readonly ownedPathGuardService: OwnedPathGuardService,
    private readonly ownedPrefixCheckService: OwnedPrefixCheckService,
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
    await this.planCleanup(location, sortedFiles, ownedPrefixes);
    const listedPaths = await this.listRecordedScaffolds(location, ownedPrefixes);
    const selection = await this.selectWrittenFiles(location, sortedFiles, listedPaths);
    const hasRecords = await Promise.all(
      ownedPrefixes.map((path) => this.ownedFileRecordService.hasRecord(location, path)),
    );
    const halfWrittenScaffoldPaths = hasRecords.includes(true)
      ? []
      : this.listHalfWritten(selection.keptScaffolds);
    const scaffoldPaths = sortedFiles
      .filter(
        ({ path, scaffold }) => scaffold !== undefined && !halfWrittenScaffoldPaths.includes(path),
      )
      .map(({ path }) => path);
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
      files: this.addRecords(
        selection.writtenFiles,
        ownedPrefixes,
        [...new Set([...listedPaths, ...scaffoldPaths])].sort(),
      ),
      ownedPaths: ownedPrefixes,
      scriptOutputs: [],
      keptScaffolds: selection.keptScaffolds,
      halfWrittenScaffoldPaths,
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

  /** Lists the scaffold files earlier builds have written or left to the user. */
  private async listRecordedScaffolds(
    location: IOutputLocation,
    ownedPaths: readonly string[],
  ): Promise<ReadonlySet<string>> {
    const records = await Promise.all(
      ownedPaths.map((path) => this.ownedFileRecordService.readRecord(location, path)),
    );
    return new Set(records.flatMap(({ scaffoldPaths }) => scaffoldPaths));
  }

  /**
   * Adds each prefix's record to the files, unless the build writes nothing under it. The first one
   * lists the scaffold files, so a user has one line to delete to get a file back. A half-written one
   * is not listed: its report says to delete it, which must bring it back.
   */
  private addRecords(
    files: readonly IOutputFile[],
    ownedPaths: readonly string[],
    scaffoldPaths: readonly string[],
  ): readonly IOutputFile[] {
    const records = ownedPaths
      .filter((ownedPath) => files.some(({ path }) => path.startsWith(ownedPath)))
      .map((ownedPath, index) =>
        this.ownedFileRecordService.buildRecord(ownedPath, files, index === 0 ? scaffoldPaths : []),
      );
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
   * @throws {OutputPathNotOwnedException} naming the first link, or else every file under a prefix
   *   that is not known to be stainlex's, with one way out; or a prefix that cannot be listed.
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
      await this.ownedPrefixCheckService.assertFilesOwned(location, ownedPath, entries, ownedFiles);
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
   * Sets aside each scaffold file that already exists, whose equivalent does, or that the user deleted.
   *
   * @param location - the output path.
   * @param files - the validated files, in path order.
   * @param listedPaths - the scaffold files earlier builds have written or left to the user.
   * @returns the files to write and the scaffold files kept, both in path order.
   */
  private async selectWrittenFiles(
    location: IOutputLocation,
    files: readonly IOutputFile[],
    listedPaths: ReadonlySet<string>,
  ): Promise<IScaffoldSelection> {
    const writtenFiles: IOutputFile[] = [];
    const keptScaffolds: IKeptScaffold[] = [];
    for (const file of files) {
      const isKept =
        file.scaffold !== undefined &&
        (await this.isScaffoldKept(location, file.path, file.scaffold));
      const isDeletedByUser = !isKept && file.scaffold !== undefined && listedPaths.has(file.path);
      if (isKept || isDeletedByUser) {
        const text = await this.readUserText(location, file.path);
        keptScaffolds.push({ file, text, isDeletedByUser });
      } else {
        writtenFiles.push(file);
      }
    }
    return { writtenFiles, keptScaffolds };
  }

  /** Reads the user's text at a scaffold file's own path; `null` when no file is there to read. */
  private async readUserText({ rootPath }: IOutputLocation, path: string): Promise<string | null> {
    const targetPath = join(rootPath, ...path.split('/'));
    const isFile = (await this.fileSystem.readEntryKind(targetPath)) === FileSystemEntryKind.file;
    return isFile ? this.fileSystem.readFile(targetPath) : null;
  }

  /**
   * Lists the kept scaffold files that hold only the start of what stainlex writes there, as a write
   * cut short by a crash leaves them.
   */
  private listHalfWritten(keptScaffolds: readonly IKeptScaffold[]): readonly string[] {
    return keptScaffolds
      .filter(({ file, text }) => {
        const userText = text === null ? null : toLfText(text);
        return userText !== null && userText !== file.content && file.content.startsWith(userText);
      })
      .map(({ file }) => file.path);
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
