/** A step's timeout when neither the step nor its check sets one (appendix A.1). */
export const defaultStepTimeoutMs = 30_000;

/** The most steps a check holds, a condition block's steps counted (appendix A.1, M17 design 2 §8.3). */
export const maxCheckSteps = 100;

/** The longest `expected` or `actual` text an assertion result carries (appendix A.4). */
export const maxTextLength = 200;

/** The longest a check may run, over every attempt, before it fails as `checkTimeout` (design §5 step 5). */
export const checkTimeLimitMs = 600_000;

/** The wait between two attempts of a check (design §5 step 5). */
export const retryDelayMs = 1_000;

/**
 * The most checks one run executes at once when `--concurrency` is not given (design §5 step 5, F50 task 1701). It is
 * per run, so a daemon or a serve call opens up to this many sockets at a time: a small runner lowers it.
 */
export const defaultMonitorConcurrency = 16;

/** The description of a `matchesSchema` assertion result: what the schema assertion records and the Slack card counts (appendix A.6). */
export const matchesSchemaDescription = 'matchesSchema';

/**
 * The longest the daemon sleeps before it reads the check files and the state again (design §8.3), so a new or edited
 * check is picked up within a minute even when every scheduled check is hours away.
 */
export const daemonRescanIntervalMs = 60_000;

/** The folder beside the state file where the daemon saves each run's HTML report (the "View full run" note). */
export const daemonReportDirectoryName = 'reports';

/** How many of its HTML reports the daemon keeps, newest first; older ones are deleted, so disk use stays bounded. */
export const daemonReportsKept = 20;

/**
 * The diagnostic code raised when a run's HTML report cannot be written; the daemon prunes its reports only when a
 * run did not raise it.
 */
export const reportFileUnwritableCode = 'Monitor/ReportFileUnwritable';

/** The most redirects one request follows before its step fails as `network` (final review C-I1). */
export const maxRedirects = 5;

/** The redirect statuses a request follows, when the `Location` names an allowed host. */
export const redirectStatuses: ReadonlySet<number> = new Set([301, 302, 303, 307, 308]);

/** The redirect statuses that re-send a `POST` as `GET` with no body, as `fetch` does; a 303 does so for any method. */
export const redirectPostToGetStatuses: ReadonlySet<number> = new Set([301, 302]);

/** The diagnostic code of a run that did nothing because another run held the lease; the run summary reads it. */
export const runLeaseHeldCode = 'Monitor/RunLeaseHeld';

/** The runner interval of a serverless run, one minute: its schedule's finest grain, so a due check is never late. */
export const serverlessRunnerIntervalMs = 60_000;

/** The report's label when `--label` is not given. */
export const defaultRunLabel = 'monitor';

/** The location of a run that names none: `--location` and `STAINLEX_MONITOR_LOCATION` unset (design 2 §7.3). */
export const defaultMonitorLocation = 'default';

/** What a location id may be: the check-name shape, lower case, at most 32 characters (design 2 §7.3). */
export const monitorLocationPattern = /^[a-z0-9][a-z0-9-]{0,31}$/u;

/**
 * A check misses runs when the gap exceeds this many intervals (design §8.2); the quorum counts a location's result
 * fresh while it is younger than this many intervals (M17 design 2 §7.5, the same missed-run rule).
 */
export const missedRunGapFactor = 2;
