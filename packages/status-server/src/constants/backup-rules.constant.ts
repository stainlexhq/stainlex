const hourMs = 60 * 60_000;

/** When backups are made, and which of them stay (F50, design part 3 §16.2). */
export const backupRules = {
  /** How old the newest backup is when something that changed since is worth another one. */
  changedAfterMs: hourMs,
  /**
   * How old the newest one gets when nothing changes. A store that stopped working is so noticed on a quiet page too, and
   * an hour is left to try again before {@link missingAfterMs}.
   */
  unchangedAfterMs: 23 * hourMs,
  /** From which age on the newest one is no protection any more: `Status/BackupMissing`. */
  missingAfterMs: 24 * hourMs,
  /** How long after a failure the next try comes. Each one copies the whole database. */
  retryAfterMs: 10 * 60_000,
  /** How many hours keep their newest backup. */
  hourlyCount: 24,
  /** How many days keep their newest backup. */
  dailyCount: 14,
} as const;
