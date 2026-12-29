/** The numbers of the rules about checks (F50, design part 2 §6.2 and §6.4). */
export const checkRules = {
  /** After how many intervals without news a feed is quiet, or a check overdue, when the monitor does not say itself. */
  quietIntervals: 3,
  /** And never sooner than this. */
  quietAfterMs: 5 * 60_000,
  /** How many failures in a row confirm a failure, when they are far enough apart. */
  failuresInRow: 2,
  /** How many of the newest ten runs confirm a failure, however they are spread. */
  failuresInRecent: 4,
  /** How many passes a check needs before its failure is over. */
  clearPasses: 2,
} as const;
