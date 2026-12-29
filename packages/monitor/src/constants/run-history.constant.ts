/**
 * The latency bucket bounds of a summary day (F48 M17, appendix §A.4): powers of two from 16 ms to 262,144 ms. A
 * duration counts in the first bucket whose bound it does not exceed; a 16th bucket holds every duration over the last
 * bound. p50 and p95 are the bound of the bucket they reach, so they are approximate.
 */
export const historyLatencyBucketBoundsMs: readonly number[] = Array.from(
  { length: 15 },
  (_, index) => 16 * 2 ** index,
);

/** How many of a check's newest results its location's summary keeps (appendix §A.4 `recent`). */
export const historyRecentKept = 50;

/** How many of a check's newest alert deliveries its location's summary keeps (ruling R29, Alerts sent). */
export const historyDeliveryKept = 10;

/** Whole UTC days of history kept when `history.keepDays` is not set (design §4.6, G-5). */
export const defaultHistoryKeepDays = 30;

/** Failure details kept per check and location when `history.failureDetailKept` is not set (design §4.4, G-4). */
export const defaultFailureDetailKept = 100;

/** The longest one-line failure summary a run record keeps (appendix §A.3). */
export const historyFailureSummaryMaxLength = 300;

/** The folder or key prefix every history object sits under, below the user's `--history` (appendix §C.1). */
export const historyKeyRoot = 'history';

/** Raised (Warning) when a run record, failure detail or daily file cannot be written (appendix §E). */
export const historyUnwritableCode = 'Monitor/HistoryUnwritable';

/** Raised (Warning) when the summary changed since this run read it, so it was not written (appendix §E). */
export const historyConflictCode = 'Monitor/HistoryConflict';

/** Raised (Warning) when a summary or daily file cannot be read (appendix §E). */
export const historyUnreadableCode = 'Monitor/HistoryUnreadable';

/**
 * Raised (Note) when all works as before an upgrade, and something new needs a step from the user (F50, appendix 2 §G):
 * never an impairment, so an upgrade alarms nobody.
 */
export const upgradeStepNeededCode = 'Monitor/UpgradeStepNeeded';

/** The length of a UTC day, `yyyy-mm-dd`, at the start of an ISO 8601 UTC string. */
export const utcDayLength = 10;
