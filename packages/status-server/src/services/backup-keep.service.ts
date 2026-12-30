import { backupRules } from '../constants/backup-rules.constant.js';
import type { IBackup } from '../interfaces/i-backup.js';

/** The length of `2026-12-29T14` and of `2026-12-29` in a time as ISO text. */
const textLengths = { hour: 13, day: 10 } as const;

/**
 * Says which backups stay (F50, design part 3 §16.2): the newest of each of 24 hours, and of each of 14 days.
 *
 * @remarks
 * Hours and days without a backup do not count, so a page that nobody touches for months, or a server that stood still, loses
 * none by the mere passing of time.
 */
export class BackupKeepService {
  /**
   * @param backups - every backup of one page, in any order.
   * @returns those that may be deleted, the oldest first. The newest is never among them.
   */
  listSuperseded(backups: readonly IBackup[]): IBackup[] {
    const newestFirst = [...backups].sort((left, right) => right.atMs - left.atMs);
    const kept = new Set([
      ...this.listNewest(newestFirst, textLengths.hour, backupRules.hourlyCount),
      ...this.listNewest(newestFirst, textLengths.day, backupRules.dailyCount),
    ]);
    return newestFirst.filter((backup) => !kept.has(backup)).reverse();
  }

  /** @returns the newest backup of each of the latest hours or days that have one. */
  private listNewest(
    newestFirst: readonly IBackup[],
    textLength: number,
    count: number,
  ): IBackup[] {
    const newestBySpan = new Map<string, IBackup>();
    for (const backup of newestFirst) {
      const span = new Date(backup.atMs).toISOString().slice(0, textLength);
      if (!newestBySpan.has(span)) newestBySpan.set(span, backup);
    }
    return [...newestBySpan.values()].slice(0, count);
  }
}
