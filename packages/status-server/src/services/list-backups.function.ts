import type { IBackupStore } from '@stainlex/status';

import type { IBackup } from '../interfaces/i-backup.js';
import { toBackup, toBackupPrefix } from './backup-name.function.js';

/**
 * Lists the backups of a page (F50, design part 3 §16.2).
 *
 * @param files - the private store.
 * @param pageId - the page.
 * @returns its backups, the newest first; rejects when the store cannot be read.
 */
export async function listBackups(
  files: Pick<IBackupStore, 'list'>,
  pageId: string,
): Promise<IBackup[]> {
  const listed = await files.list(toBackupPrefix(pageId));
  return listed
    .map((file) => toBackup(pageId, file))
    .filter((backup) => backup !== null)
    .sort((left, right) => right.atMs - left.atMs);
}

/**
 * Finds the newest backup that counts. One from the future was named by a clock that was wrong, and would stand in the way.
 *
 * @param newestFirst - the backups, as {@link listBackups} gives them.
 * @param nowMs - now.
 * @returns when it was made; `null` when there is none.
 */
export function findNewestAtMs(newestFirst: readonly IBackup[], nowMs: number): number | null {
  return newestFirst.find(({ atMs }) => atMs <= nowMs)?.atMs ?? null;
}
