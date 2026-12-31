import { access } from 'node:fs/promises';

import { DatabaseUnusableException, SchemaStepService } from '@stainlex/status';
import type { IClosableStatusDatabase } from '@stainlex/status-runners';
import type { IClock } from '@stainlex/writer-kit';

import { BackupUnusableException } from '../exceptions/backup-unusable.exception.js';
import type { IStatusRestoreOutcome } from '../interfaces/i-status-restore-outcome.js';
import type { IStatusRestoreParts } from '../interfaces/i-status-restore-parts.js';
import type { IStatusRestoreRequest } from '../interfaces/i-status-restore-request.js';

/** What a database says of its page. */
interface IRestoredPageRow {
  id: string;
  name: string;
  lastChangeAt: number | null;
}

/** The one answer of SQLite's full check. */
interface ICheckRow {
  integrity_check: string;
}

/**
 * Puts a backup in the place of the server's database (F50, design part 3 §16.2). This is the only thing that starts a restore.
 *
 * @remarks
 * Everything is checked and changed on a copy beside the database, which takes its place at the very end. The backup is only
 * read. Naming the database's own file is right too: it is how somebody who copied an old volume by hand says so.
 */
export class StatusRestoreService {
  /** @param parts - the modules and the adapters. */
  constructor(private readonly parts: IStatusRestoreParts) {}

  /**
   * Restores a backup.
   *
   * @param request - which backup, and which database it becomes.
   * @returns what was restored, and where the old database is kept.
   * @throws {DatabaseInUseException} while a server runs on the database.
   * @throws {BackupUnusableException} when the backup is not there, damaged, too new, without a page or of another page.
   */
  async restore({
    backupPath,
    databasePath,
  }: IStatusRestoreRequest): Promise<IStatusRestoreOutcome> {
    const { databaseFiles, clock } = this.parts;
    await access(backupPath).catch(() => {
      throw new BackupUnusableException(backupPath, 'there is no file that can be read there');
    });
    await databaseFiles.assertUnused(databasePath);
    const presentPage = await this.readPresentPage(databasePath);
    const stagedPath = await databaseFiles.stage(backupPath, databasePath);
    try {
      const page = await this.prepare(stagedPath, backupPath, presentPage);
      const second = clock.now().toISOString().slice(0, 19).replaceAll(':', '-');
      const keptPath = `${databasePath}.before-restore-${second}Z`;
      const isKept = await databaseFiles.putInPlace(stagedPath, databasePath, keptPath);
      return {
        databasePath,
        keptPath: isKept ? keptPath : null,
        pageName: page.name,
        lastChangeAt: page.lastChangeAt === null ? null : new Date(page.lastChangeAt),
      };
    } finally {
      await databaseFiles.discard(stagedPath);
    }
  }

  /** @returns the page of the database that is there; `null` when it has none, or cannot be read, which a restore is for. */
  private async readPresentPage(databasePath: string): Promise<IRestoredPageRow | null> {
    const database = await this.parts.openDatabase(databasePath).catch((error: unknown) => {
      if (error instanceof DatabaseUnusableException) return null;
      throw error;
    });
    if (database === null) return null;
    try {
      return await readPageRow(database);
    } catch {
      return null;
    } finally {
      database.close();
    }
  }

  /** Checks the copy, brings it to the schema of this release and marks it. @returns its page. */
  private async prepare(
    stagedPath: string,
    backupPath: string,
    presentPage: IRestoredPageRow | null,
  ): Promise<IRestoredPageRow> {
    const { clock, serverModule, statusModule } = this.parts;
    const database = await this.openStaged(stagedPath, backupPath);
    try {
      await assertWhole(database, backupPath);
      const page = await readPageRow(database).catch(() => null);
      if (page === null) {
        throw new BackupUnusableException(backupPath, 'there is no status page in it');
      }
      if (presentPage !== null && presentPage.id !== page.id) {
        throw new BackupUnusableException(
          backupPath,
          `it is of the page "${page.name}", and the database that is there is of another one, "${presentPage.name}". If you mean it, move that file away first`,
        );
      }
      await upgrade(database, clock);
      const store = statusModule.createStore(database);
      await serverModule.createRestoreMarkService(store).markRestored(page.id);
      return page;
    } finally {
      database.close();
    }
  }

  /** Opens the copy, and says of the backup what is wrong with it. */
  private async openStaged(
    stagedPath: string,
    backupPath: string,
  ): Promise<IClosableStatusDatabase> {
    try {
      return await this.parts.openDatabase(stagedPath);
    } catch (error) {
      if (!(error instanceof DatabaseUnusableException)) throw error;
      throw new BackupUnusableException(backupPath, error.reason);
    }
  }
}

/** Brings the copy to the schema of this release, without what an earlier one left readable of deleted rows. */
async function upgrade(database: IClosableStatusDatabase, clock: IClock): Promise<void> {
  const schemaSteps = new SchemaStepService(database, clock);
  if (await schemaSteps.isUpgradePending()) await database.clearDeleted();
  await schemaSteps.applyPendingSteps();
}

/** Refuses a backup whose tables and indexes do not agree; opening it has found any page that is broken. */
async function assertWhole(database: IClosableStatusDatabase, backupPath: string): Promise<void> {
  const [row] = await database.readAll<ICheckRow>({ sql: 'PRAGMA integrity_check(1)', values: [] });
  if (row?.integrity_check !== 'ok') {
    throw new BackupUnusableException(
      backupPath,
      `it is damaged (${row?.integrity_check ?? 'the check gave no answer'})`,
    );
  }
}

/** @returns the page; `null` before the set-up; rejects when the file has no such tables. */
async function readPageRow(database: IClosableStatusDatabase): Promise<IRestoredPageRow | null> {
  const [page] = await database.readAll<IRestoredPageRow>({
    sql: `SELECT id, name, (SELECT MAX(at) FROM change WHERE pageId = page.id) AS lastChangeAt
  FROM page ORDER BY id LIMIT 1`,
    values: [],
  });
  return page ?? null;
}
