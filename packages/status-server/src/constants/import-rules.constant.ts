/** What the import from Statuspage goes by (F50, design part 3 §13). */
export const importRules = {
  /**
   * The first day on which Statuspage asked everybody who was added by email to confirm (raw 15 §4: the staff post of that day).
   * Its API does not say who was added before without being asked.
   */
  everybodyAskedSince: '2024-02-29',
  /** How many things a line of the report names; the others are a number. */
  namedAtMost: 5,
  /** How long one image of the old page may take in all (F50, design part 3 §15). */
  imageTimeoutMs: 10_000,
  /** How many rows of the staging table one content write brings over. */
  batchSize: 100,
  /** The same of incidents and maintenances, which have long texts: while one write lasts, the server answers nobody. */
  eventBatchSize: 50,
} as const;

/** The screen of the import (F50, design appendix §D, screen 11). */
export const importPath = '/import';

/** How many people of a list are in memory at once, and in one write: some milliseconds, after which the server does other things. */
export const subscribersAtOnce = 100;
