import { join } from 'node:path';

import { DomainException } from '@stainlex/diagnostics';

import { OutputPathNotOwnedException } from '../exceptions/output-path-not-owned.exception.js';
import { OutputWriteFailedException } from '../exceptions/output-write-failed.exception.js';
import type { IOutputFile } from '../interfaces/i-output-file.js';
import type { IPreparedOutput } from '../interfaces/i-prepared-output.js';
import type { IFileSystem } from '../ports/file-system.port.js';
import type { OwnedFileRecordService } from './owned-file-record.service.js';
import type { OwnedOutputService } from './owned-output.service.js';
import type { OwnedPathGuardService } from './owned-path-guard.service.js';
import { OwnedSyncJournalService } from './owned-sync-journal.service.js';

/**
 * Commits a prepared output with owned paths as a per-file sync (M20 D222, task 1542).
 *
 * @remarks
 * - No directory is ever renamed, so a dev-server watcher on the tree never sees one (Windows
 *   EPERM/EBUSY): an unchanged file is not touched, and a changed one is rewritten in place.
 * - Leftovers go first and the records last. So a case-only rename never deletes the new file, and
 *   after a crash the old record is still there, with each new file matching what is written next.
 * - Every file is backed up outside the output path before it is replaced or deleted. When a step
 *   fails, every change is undone that can be, and only a file that really differs from before is
 *   reported, with where its previous text is.
 */
export class OwnedFileSyncService {
  /**
   * @param fileSystem - the file system to write through.
   * @param ownedOutputService - checks the prefixes again and finds the leftovers.
   * @param ownedFileRecordService - names the records, which are written last.
   * @param ownedPathGuardService - refuses a link just before each write and delete.
   */
  constructor(
    private readonly fileSystem: IFileSystem,
    private readonly ownedOutputService: OwnedOutputService,
    private readonly ownedFileRecordService: OwnedFileRecordService,
    private readonly ownedPathGuardService: OwnedPathGuardService,
  ) {}

  /**
   * Syncs the prepared files into the output path, then deletes the staging and backup directories.
   *
   * @param prepared - what `prepare` returned, with `ownedPaths` set.
   * @param ownedPaths - the owned prefixes.
   * @throws {OutputPathNotOwnedException} when something the build may not replace, or a link,
   *   appeared under an owned prefix since `prepare`. Every change made so far is undone.
   * @throws {OutputWriteFailedException} when the file system refuses a step. Every change is undone;
   *   a file that cannot be is named with its backup, and the backup directory is then kept.
   * @remarks
   * A scaffold file that appeared since `prepare` is the user's and is left alone.
   */
  async commitOwnedFiles(prepared: IPreparedOutput, ownedPaths: readonly string[]): Promise<void> {
    const journal = new OwnedSyncJournalService(this.fileSystem, prepared);
    try {
      const cleanup = await this.ownedOutputService.planCleanup(
        prepared,
        prepared.files,
        ownedPaths,
      );
      for (const path of cleanup.filePaths) {
        await this.assertNoLink(prepared, path);
        await journal.noteExistingFile(path);
        await this.fileSystem.remove(this.resolve(prepared.rootPath, path));
      }
      for (const path of [...cleanup.directoryPaths].reverse()) {
        // Best effort, and only when empty: a directory left behind never blocks a later build.
        const directory = this.resolve(prepared.rootPath, path);
        await this.fileSystem.removeEmptyDirectory(directory).catch(() => undefined);
      }
      for (const file of this.orderRecordsLast(prepared.files, ownedPaths)) {
        await this.syncFile(prepared, file, journal);
      }
    } catch (error) {
      throw await this.undoSync(prepared, journal, error);
    }
    await this.removeBestEffort(prepared.temporaryPath);
    await this.removeBestEffort(prepared.backupPath);
  }

  /** Lists the files with each prefix's record after every other file. */
  private orderRecordsLast(
    files: readonly IOutputFile[],
    ownedPaths: readonly string[],
  ): readonly IOutputFile[] {
    const recordPaths = ownedPaths.map((path) => this.ownedFileRecordService.toRecordPath(path));
    const isRecord = ({ path }: IOutputFile): boolean => recordPaths.includes(path);
    return [...files.filter((file) => !isRecord(file)), ...files.filter(isRecord)];
  }

  /**
   * Writes one prepared file, unless it is unchanged or a scaffold file the user has since created.
   *
   * @param prepared - the prepared output.
   * @param file - the file to sync.
   * @param journal - notes the file just before it is written.
   */
  private async syncFile(
    prepared: IPreparedOutput,
    file: IOutputFile,
    journal: OwnedSyncJournalService,
  ): Promise<void> {
    const targetPath = this.resolve(prepared.rootPath, file.path);
    if (await this.isLeftAlone(prepared, targetPath, file)) {
      return;
    }
    // The staged bytes, written in place and never renamed, so a file another process holds open (a
    // dev server on Windows) is still replaced.
    const text = await this.fileSystem.readFile(this.resolve(prepared.temporaryPath, file.path));
    if ((await this.fileSystem.readEntryKind(targetPath)) === null) {
      await journal.noteNewFile(file.path);
      if (!(await this.fileSystem.createFile(targetPath, text))) {
        journal.forgetLastFile();
        this.assertScaffold(prepared, file);
        return;
      }
    } else {
      await journal.noteExistingFile(file.path);
      await this.fileSystem.writeFile(targetPath, text);
    }
    if (file.isExecutable === true) {
      await this.fileSystem.makeExecutable(targetPath);
    }
  }

  /**
   * Tells whether the sync leaves a file as it is: a scaffold file the user has since created, or
   * an owned file whose text is already the prepared text.
   *
   * @throws {OutputPathNotOwnedException} when an owned file is reached through a link.
   */
  private async isLeftAlone(
    prepared: IPreparedOutput,
    targetPath: string,
    file: IOutputFile,
  ): Promise<boolean> {
    if (file.scaffold !== undefined) {
      return this.ownedOutputService.isScaffoldKept(prepared, file.path, file.scaffold);
    }
    await this.assertNoLink(prepared, file.path);
    return (
      (await this.fileSystem.exists(targetPath)) &&
      (await this.fileSystem.readFile(targetPath)) === file.content
    );
  }

  /** Refuses an owned file that appeared just as it was to be created; a scaffold file is the user's. */
  private assertScaffold(prepared: IPreparedOutput, file: IOutputFile): void {
    if (file.scaffold === undefined) {
      throw new OutputPathNotOwnedException(
        prepared.outputPath,
        `'${file.path}', which appeared while the build was writing`,
        'Move or delete it, then build again.',
      );
    }
  }

  private async assertNoLink(prepared: IPreparedOutput, path: string): Promise<void> {
    const ownedPath = prepared.ownedPaths?.find((prefix) => path.startsWith(prefix));
    if (ownedPath !== undefined) {
      await this.ownedPathGuardService.assertNoLinkTo(prepared, ownedPath, path);
    }
  }

  /**
   * Undoes a failed sync, deletes the staging directory, and builds the exception to throw.
   *
   * @param prepared - the prepared output.
   * @param journal - the changes to undo.
   * @param error - whatever made the sync fail.
   * @returns a `DomainException` as it is, else an `OutputWriteFailedException` keeping the
   *   failure's message; when something could not be undone, an `OutputWriteFailedException` that
   *   says what, and the backup directory is kept.
   */
  private async undoSync(
    prepared: IPreparedOutput,
    journal: OwnedSyncJournalService,
    error: unknown,
  ): Promise<DomainException> {
    const { outputPath, rootPath, temporaryPath, backupPath } = prepared;
    const failures = await journal.undo();
    await this.removeBestEffort(temporaryPath);
    if (failures.length === 0) {
      await this.removeBestEffort(backupPath);
      if (error instanceof DomainException) {
        return error;
      }
    }
    const reason = error instanceof Error ? error.message : String(error);
    return new OutputWriteFailedException(outputPath, [reason, ...failures].join('; '), [
      temporaryPath,
      backupPath,
      rootPath,
    ]);
  }

  private async removeBestEffort(path: string): Promise<void> {
    await this.fileSystem.remove(path).catch(() => undefined);
  }

  private resolve(directory: string, path: string): string {
    return join(directory, ...path.split('/'));
  }
}
