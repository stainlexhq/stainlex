import { describe, expect, it } from 'vitest';

import type { IBackup } from '../interfaces/i-backup.js';
import { BackupKeepService } from './backup-keep.service.js';

const hourMs = 3_600_000;
const newestMs = Date.parse('2026-12-29T14:30:00Z');

/** @returns a backup of some hours before the newest. */
function createBackup(hoursAgo: number): IBackup {
  const atMs = newestMs - hoursAgo * hourMs;
  return { key: new Date(atMs).toISOString(), atMs, sizeBytes: 1 };
}

/** @returns the keys that stay. */
function listKept(backups: readonly IBackup[]): string[] {
  const superseded = new BackupKeepService().listSuperseded(backups);
  return backups.filter((backup) => !superseded.includes(backup)).map(({ key }) => key);
}

describe('BackupKeepService (F50, task 1769)', () => {
  it('keeps 24 hourly and 14 daily backups of a page that changes all the time', () => {
    const backups = Array.from({ length: 24 * 40 }, (_, hoursAgo) => createBackup(hoursAgo));

    const kept = listKept(backups);

    const hourly = backups.slice(0, 24).map(({ key }) => key);
    // The last backup of each day before is the one of 23:30.
    const daily = Array.from({ length: 12 }, (_, index) => createBackup(15 + 24 * (index + 1)).key);
    expect(kept).toEqual([...hourly, ...daily]);
  });

  it('never gives up the newest, nor any while there are few', () => {
    const few = [0, 0.1, 30, 24 * 90, 24 * 365].map(createBackup);

    expect(listKept(few)).toEqual([0, 30, 24 * 90, 24 * 365].map((ago) => createBackup(ago).key));
    expect(new BackupKeepService().listSuperseded([])).toEqual([]);
  });

  it('ends at the same backups whether it clears away each time or once', () => {
    let kept: IBackup[] = [];
    const all = Array.from({ length: 24 * 40 }, (_, index) => createBackup(24 * 40 - index));
    for (const backup of all) {
      kept.push(backup);
      const superseded = new BackupKeepService().listSuperseded(kept);
      kept = kept.filter((one) => !superseded.includes(one));
      expect(kept.length).toBeLessThanOrEqual(38);
    }

    expect(kept.map(({ key }) => key)).toEqual(listKept(all));
  });
});
