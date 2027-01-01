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
  /** How long the public page of one incident may take. It is shorter than a lease. */
  publicPageTimeoutMs: 20_000,
  /** How often it is asked for while the trouble may pass. */
  publicPageTries: 3,
  /** The most bytes of one such page. */
  publicPageBytes: 4 * 1024 * 1024,
  /** How many rows of the staging table one content write brings over. */
  batchSize: 100,
  /** The same of incidents and maintenances, which have long texts: while one write lasts, the server answers nobody. */
  eventBatchSize: 50,
  /** How old what was read before a stop may be to be used by the next reading. */
  staleAfterMs: 3_600_000,
  /**
   * The most pages of one list, which are a million rows. The largest plan has 25,000 subscribers, 250 pages (raw 15 §1.2), and at the pace
   * of an import so many pages take three hours.
   */
  listPagesAtMost: 10_000,
  /** How long the key waits in memory until somebody has said which page of the account it is. */
  choiceWaitMs: 600_000,
  /** How often it is looked whether whoever gave the key is still signed in. */
  choiceLookMs: 1_000,
  /** How long after the first stop of an import that writes the page is not published. */
  publishingHeldMs: 600_000,
  /** The same while an import is at work, which may bring the incidents any moment. */
  publishingHeldAtWorkMs: 1_200_000,
  /** How often a server that starts looks whether the lease of one that has died, or of a command, is free. */
  leaseRetryMs: 10_000,
} as const;

/** The time zone of a new page when nobody knows the one it had. */
export const usualTimeZone = 'UTC';

/** The screen of the import (F50, design appendix §D, screen 11). */
export const importPath = '/import';

/** The same with the form for one more import. */
export const importAgainPath = `${importPath}?again=yes`;

/** The parameter and the field that say which service it is. Without it a form is for Statuspage, as every one was before task 1910. */
export const importSourceField = 'from';

/** The first screen of the import, which asks for the service, whatever was imported before. */
export const importServicePath = `${importAgainPath}&${importSourceField}=other`;

/** The field with the key of the service's API. No page has its value in it, a refused form included. */
export const importKeyField = 'apiKey';

/** How many people of a list are in memory at once, and in one write: some milliseconds, after which the server does other things. */
export const subscribersAtOnce = 100;
