import { type IStatusReader, LeaseName, logLine, StatusConfigPart } from '@stainlex/status';

import { backupRules } from '../constants/backup-rules.constant.js';
import { BackupMissingException } from '../exceptions/backup-missing.exception.js';
import type { IBackup } from '../interfaces/i-backup.js';
import type { IBackupPartServices } from '../interfaces/i-backup-part-services.js';
import type { ITickPart } from '../interfaces/i-tick-part.js';
import type { BackupService } from './backup.service.js';
import { describeFailure } from './describe-failure.function.js';
import { formatMoment } from './format-moment.function.js';
import { readPage } from './read-page.function.js';

/** A try that failed. */
interface IFailedTry {
  atMs: number;
  error: unknown;
}

/**
 * Makes a backup every hour in which something changed, and one a day whatever happens (F50, design part 3 §16.2).
 *
 * @remarks
 * - **The store is asked before each backup,** since another server or a person may have made one. In between, what it said
 *   last is enough, so a tick costs one small read of the database.
 * - **One try at a time.** A tick stops waiting for a store that hangs, and the next tick then waits for the same try and makes
 *   no second copy.
 * - **A try that failed stays failed** for ten minutes, so that a store that refuses does not have the database copied every
 *   minute. A failure is `Status/BackupMissing` once the last good backup is a day old.
 */
export class BackupPartService implements ITickPart {
  readonly leaseName = LeaseName.backup;

  readonly configPart = StatusConfigPart.backup;

  private underWay: Promise<void> | null = null;

  private failedTry: IFailedTry | null = null;

  private hasAskedStore = false;

  /** Since when this server has known nothing of the store. */
  private firstTriedAtMs: number | null = null;

  /** @param services - what makes the backups, and what remembers them. */
  constructor(private readonly services: IBackupPartServices) {}

  /** Makes a backup if one is due. Before the set-up there is no page, and nothing to keep. */
  async run(): Promise<void> {
    const { backups } = this.services;
    const page = await readPage(this.services.reader);
    if (backups === null || page === null) return;
    this.underWay ??= this.attempt(backups, page.id).finally(() => {
      this.underWay = null;
    });
    await this.underWay;
  }

  /** Keeps nothing: the log and the team have it, and Home has the time of the last backup. */
  noteFailure(): Promise<void> {
    return Promise.resolve();
  }

  /** Makes a backup if one is due, and says with a failure whether there is still a good one. */
  private async attempt(backups: BackupService, pageId: string): Promise<void> {
    const nowMs = this.services.clock.now().getTime();
    this.firstTriedAtMs ??= nowMs;
    if (this.failedTry === null || nowMs - this.failedTry.atMs >= backupRules.retryAfterMs) {
      this.failedTry = null;
      await this.backUpWhenDue(backups, pageId).catch((error: unknown) => {
        this.failedTry = { atMs: nowMs, error };
      });
    }
    if (this.failedTry !== null) throw this.toFailure(this.failedTry.error);
  }

  private async backUpWhenDue(backups: BackupService, pageId: string): Promise<void> {
    const { lastBackup, reportFailure } = this.services;
    if (this.hasAskedStore && !(await this.isDue(pageId))) return;
    lastBackup.note(this.findNewestAtMs(await backups.listBackups(pageId)));
    this.hasAskedStore = true;
    if (!(await this.isDue(pageId))) return;
    const { backup, undeletedCount } = await backups.backUp(pageId);
    lastBackup.note(backup.atMs);
    if (undeletedCount > 0) {
      reportFailure(
        logLine`The backup was made. Old backups that the store did not let be deleted: ${String(undeletedCount)}.`,
      );
    }
  }

  /** @returns the time of the newest backup. One from the future was named by a clock that was wrong, and would stand in the way. */
  private findNewestAtMs(newestFirst: readonly IBackup[]): number | null {
    const nowMs = this.services.clock.now().getTime();
    return newestFirst.find(({ atMs }) => atMs <= nowMs)?.atMs ?? null;
  }

  private async isDue(pageId: string): Promise<boolean> {
    const { madeAtMs } = this.services.lastBackup;
    if (madeAtMs === null) return true;
    const ageMs = this.services.clock.now().getTime() - madeAtMs;
    // Less than nothing is what a clock that was set back gives; the store then says which one counts.
    if (ageMs >= 0 && ageMs < backupRules.changedAfterMs) return false;
    return (
      ageMs < 0 ||
      ageMs >= backupRules.unchangedAfterMs ||
      hasChanged(this.services.reader, pageId, madeAtMs)
    );
  }

  /** @returns the failure as it is while there is a good backup, and `Status/BackupMissing` after that. */
  private toFailure(error: unknown): unknown {
    const { madeAtMs } = this.services.lastBackup;
    const nowMs = this.services.clock.now().getTime();
    const knownAtMs = this.hasAskedStore ? madeAtMs : this.firstTriedAtMs;
    const isProtected = knownAtMs !== null && nowMs - knownAtMs < backupRules.missingAfterMs;
    if (isProtected) return error;
    return new BackupMissingException(
      madeAtMs === null ? null : formatMoment(madeAtMs),
      describeFailure(error),
    );
  }
}

/** @returns whether the change log has something from after a backup: every change of the page, its people and its keys is there. */
async function hasChanged(
  reader: IStatusReader,
  pageId: string,
  sinceMs: number,
): Promise<boolean> {
  // What an owner changes before the set-up has no page's id.
  const changes = await reader.readAll({
    sql: "SELECT 1 FROM change WHERE pageId IN (?1, '') AND at >= ?2 LIMIT 1",
    values: [pageId, sinceMs],
  });
  return changes.length > 0;
}
