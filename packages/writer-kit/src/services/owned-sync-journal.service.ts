import { dirname, join } from 'node:path';

import type { IOwnedFileChange } from '../interfaces/i-owned-file-change.js';
import type { IPreparedOutput } from '../interfaces/i-prepared-output.js';
import type { IFileSystem } from '../ports/file-system.port.js';

/**
 * The changes one owned-prefix sync has made, and how to undo them (M20 task 1542).
 *
 * @remarks
 * Holds state, so one is made per commit. A file is noted just before it is touched, which is why a
 * write that fails part-way is undone too.
 */
export class OwnedSyncJournalService {
  private readonly changes: IOwnedFileChange[] = [];

  private readonly createdDirectories: string[] = [];

  /**
   * @param fileSystem - the file system to write through.
   * @param prepared - the output being committed, whose `backupPath` holds the backups.
   */
  constructor(
    private readonly fileSystem: IFileSystem,
    private readonly prepared: IPreparedOutput,
  ) {}

  /**
   * Backs up an existing file that is about to be replaced or deleted, and notes it.
   *
   * @param path - the file's POSIX path, relative to the output root.
   */
  async noteExistingFile(path: string): Promise<void> {
    const targetPath = this.resolve(this.prepared.rootPath, path);
    const backupFilePath = this.resolve(this.prepared.backupPath, path);
    await this.fileSystem.makeDirectory(dirname(backupFilePath));
    await this.fileSystem.copyFile(targetPath, backupFilePath);
    this.changes.push({ path, targetPath, backupFilePath });
  }

  /**
   * Creates the missing directories of a file that is about to be created, and notes it and them.
   *
   * @param path - the file's POSIX path, relative to the output root.
   */
  async noteNewFile(path: string): Promise<void> {
    const segments = path.split('/').slice(0, -1);
    for (let count = 0; count <= segments.length; count += 1) {
      const directory = join(this.prepared.rootPath, ...segments.slice(0, count));
      if ((await this.fileSystem.readEntryKind(directory)) === null) {
        await this.fileSystem.makeDirectory(directory);
        this.createdDirectories.push(directory);
      }
    }
    const targetPath = this.resolve(this.prepared.rootPath, path);
    this.changes.push({ path, targetPath, backupFilePath: null });
  }

  /** Forgets the last noted file, which turned out to be the user's, so undoing leaves it alone. */
  forgetLastFile(): void {
    this.changes.pop();
  }

  /**
   * Undoes every change it can, last first, then removes the directories the sync created that are
   * empty again.
   *
   * @returns what could not be undone, one sentence part per file with where its previous text is;
   *   empty when the output path is as it was. A file that already equals its backup is not a
   *   failure: a read-only file refuses the restore for the reason it refused the write.
   */
  async undo(): Promise<readonly string[]> {
    const failures: string[] = [];
    for (const change of [...this.changes].reverse()) {
      const failure = await this.undoChange(change);
      if (failure !== null) {
        failures.push(failure);
      }
    }
    for (const directory of [...this.createdDirectories].reverse()) {
      await this.fileSystem.removeEmptyDirectory(directory).catch(() => undefined);
    }
    return failures;
  }

  private async undoChange({
    path,
    targetPath,
    backupFilePath,
  }: IOwnedFileChange): Promise<string | null> {
    try {
      if (backupFilePath === null) {
        await this.fileSystem.remove(targetPath);
      } else {
        await this.fileSystem.makeDirectory(dirname(targetPath));
        await this.fileSystem.copyFile(backupFilePath, targetPath);
      }
      return null;
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      if (backupFilePath === null) {
        return `'${path}', which this build created, could not be deleted (${reason})`;
      }
      return (await this.isSameText(targetPath, backupFilePath))
        ? null
        : `'${path}' could not be put back (${reason}); its previous text is in '${backupFilePath}'`;
    }
  }

  private async isSameText(targetPath: string, backupFilePath: string): Promise<boolean> {
    try {
      const [text, previousText] = await Promise.all([
        this.fileSystem.readFile(targetPath),
        this.fileSystem.readFile(backupFilePath),
      ]);
      return text === previousText;
    } catch {
      return false;
    }
  }

  private resolve(directory: string, path: string): string {
    return join(directory, ...path.split('/'));
  }
}
