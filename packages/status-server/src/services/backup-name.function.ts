import type { IListedFile } from '@stainlex/status';

import type { IBackup } from '../interfaces/i-backup.js';

/** The name of a backup, by its time in UTC. A colon is no character for a file's name on Windows. */
const namePattern = /^(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d)Z\.sqlite$/u;

/** @returns the start of the key of every backup of a page, so that two pages can share a store. */
export function toBackupPrefix(pageId: string): string {
  return `${pageId}/`;
}

/**
 * Names a backup (F50, design part 3 §16.2).
 *
 * @param pageId - the page.
 * @param atMs - when it was begun; the name has whole seconds.
 * @returns its key in the private store.
 */
export function toBackupKey(pageId: string, atMs: number): string {
  const second = new Date(atMs).toISOString().slice(0, 19).replaceAll(':', '-');
  return `${toBackupPrefix(pageId)}${second}Z.sqlite`;
}

/**
 * Reads what a file in the private store is.
 *
 * @param pageId - the page.
 * @param file - the file as the store lists it.
 * @returns the backup; `null` for whatever we did not name, which nothing here may count or delete.
 */
export function toBackup(pageId: string, { key, sizeBytes }: IListedFile): IBackup | null {
  const [, day, hour, minute, second] =
    namePattern.exec(key.slice(toBackupPrefix(pageId).length)) ?? [];
  if (day === undefined || hour === undefined || minute === undefined || second === undefined) {
    return null;
  }
  const atMs = Date.parse(`${day}T${hour}:${minute}:${second}Z`);
  return Number.isNaN(atMs) ? null : { key, atMs, sizeBytes };
}
