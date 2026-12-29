import { constants } from 'node:fs';
import { access, chmod, copyFile, open, rename, rm } from 'node:fs/promises';

import { DatabaseInUseException } from '../exceptions/database-in-use.exception.js';
import { NodeSqliteStatusDatabase } from './node-sqlite.status-database.js';

/** What SQLite keeps beside a database that is in WAL mode. */
const companionEndings = ['-wal', '-shm'];

/**
 * Puts another database in the place of the one a server uses (F50, design part 3 §16.2).
 *
 * @remarks
 * The new one is finished beside the old one, and takes its place by one rename. So a command that dies at any point leaves
 * the old database whole, or the new one. The old one is copied first and never deleted: whoever restored the wrong file can
 * go back.
 */
export class DatabaseFileService {
  /**
   * Refuses a database that somebody has open.
   *
   * @param databasePath - the database file; one that is not there is in nobody's use.
   * @throws {DatabaseInUseException} when a server runs on it.
   */
  async assertUnused(databasePath: string): Promise<void> {
    if (!(await isThere(databasePath))) return;
    if ((await NodeSqliteStatusDatabase.closeForAll(databasePath)) === 'inUse') {
      throw new DatabaseInUseException(databasePath);
    }
  }

  /**
   * Copies a backup to where it can be worked on. The backup itself is only read.
   *
   * @param backupPath - the backup, or any status database.
   * @param databasePath - the database it is to replace.
   * @returns the path of the copy, beside that database; what an earlier command left there is gone.
   */
  async stage(backupPath: string, databasePath: string): Promise<string> {
    const stagedPath = `${databasePath}.restoring`;
    await this.discard(stagedPath);
    await copyPrivately(backupPath, stagedPath);
    // A database that somebody copied by hand from a volume has its newest changes in the file beside it.
    if (await isThere(`${backupPath}-wal`)) {
      await copyPrivately(`${backupPath}-wal`, `${stagedPath}-wal`);
    }
    return stagedPath;
  }

  /**
   * Deletes a staged copy.
   *
   * @param stagedPath - as {@link stage} gave it.
   */
  async discard(stagedPath: string): Promise<void> {
    await rm(stagedPath, { force: true });
    await deleteCompanions(stagedPath);
  }

  /**
   * Lets a staged copy take the place of the database.
   *
   * @param stagedPath - the copy, finished and closed.
   * @param databasePath - the database it replaces.
   * @param keptPath - where the old one is kept; a name nobody has used.
   * @returns whether there was an old one to keep.
   * @throws {DatabaseInUseException} when a server has started on the old one meanwhile. Nothing was changed.
   */
  async putInPlace(stagedPath: string, databasePath: string, keptPath: string): Promise<boolean> {
    // Everything of the new database must be in the one file that is renamed, and on the disk.
    await this.assertUnused(stagedPath);
    await flush(stagedPath);
    const hasOld = await isThere(databasePath);
    if (hasOld) {
      await this.keepOld(databasePath, keptPath);
      await this.assertUnused(databasePath).catch(async (error: unknown) => {
        await rm(keptPath, { force: true });
        throw error;
      });
    }
    // Without the old main file, SQLite would take these for the new one's.
    await deleteCompanions(databasePath);
    await rename(stagedPath, databasePath);
    return hasOld;
  }

  /** Copies the old database, with what is beside it when it is too damaged for SQLite to put into it. */
  private async keepOld(databasePath: string, keptPath: string): Promise<void> {
    await copyPrivately(databasePath, keptPath, constants.COPYFILE_EXCL);
    if (await isThere(`${databasePath}-wal`)) {
      await copyPrivately(`${databasePath}-wal`, `${keptPath}-wal`);
    }
  }
}

/** @returns whether there is a file. */
async function isThere(path: string): Promise<boolean> {
  return access(path).then(
    () => true,
    () => false,
  );
}

/** Copies a file for this user alone, whoever may read the original. */
async function copyPrivately(from: string, to: string, mode?: number): Promise<void> {
  await copyFile(from, to, mode);
  await chmod(to, 0o600);
}

/** Has a file written to the disk itself, so that a power cut after the rename leaves no empty database. */
async function flush(path: string): Promise<void> {
  const file = await open(path, 'r+');
  try {
    await file.sync();
  } finally {
    await file.close();
  }
}

async function deleteCompanions(databasePath: string): Promise<void> {
  for (const ending of companionEndings) await rm(`${databasePath}${ending}`, { force: true });
}
