/** The directory of the check files when `--dir` is not given (F48, design §3.4). */
export const monitorDefaultCheckDirectory = 'monitors';

/** The state file when `--state` is not given (F48, appendix C.1). */
export const monitorDefaultStatePath = '.stainlex/monitor-state.json';

/** The HTML run report when `--report-file` is not given (F48, the 2026-12-11 "View full run" note). */
export const monitorDefaultReportPath = '.stainlex/monitor-report.html';

/** The directory `monitor generate` writes to when `--out` is not given (F48, design §3.4). */
export const monitorDefaultGenerateDirectory = 'monitors/generated';

/**
 * The start of the directory `monitor bundle` writes to when `--out` is not given: the target follows, as in
 * `dist/monitor-aws-lambda` (F48, M16 appendix §B.1).
 */
export const monitorDefaultBundleDirectoryPrefix = 'dist/monitor-';

/** The directory `monitor import runscope` writes to when `--out` is not given (F48, design §3.4). */
export const monitorDefaultImportDirectory = 'monitors';

/** The variable that holds the Runscope token when `--token-env` is not given (F48, appendix F.1). */
export const monitorDefaultTokenVariable = 'RUNSCOPE_ACCESS_TOKEN';

/** The help of `--location` on `monitor run`, `daemon` and `serve` (F48 M17, design 2 §7.3). */
export const monitorLocationHelp =
  'where this run reports it ran, 1 to 32 lower-case letters, digits or hyphens (default: STAINLEX_MONITOR_LOCATION, else default)';

/** The help of `--dashboard` on `monitor run`, `daemon` and `serve` (F48 M17, design §4.7). */
export const monitorDashboardHelp =
  'rewrite the dashboard site under this directory or store prefix after each run; it reads the run history, so it needs one (default: STAINLEX_MONITOR_DASHBOARD, else none)';

/** The help of `--no-excerpts` on `monitor run`, `daemon` and `serve`, where it applies to `--dashboard` (F48 M17). */
export const monitorNoExcerptsHelp =
  'leave response excerpts out of the dashboard that --dashboard rebuilds';

/**
 * The help of `--concurrency` on `monitor run`, `daemon` and `serve` (F50 task 1701): the limit is per run, so a daemon
 * or a serve call opens that many sockets at once.
 */
export const monitorConcurrencyHelp =
  'the most checks one run executes at once, a whole number from 1; each check holds a socket, so lower it on a small runner';

/** The help of `--history` on `monitor run`, `daemon` and `serve` (F48 M17, appendix §C.1). */
export const monitorHistoryHelp =
  'where the run history is kept: a directory, s3://bucket[/prefix] or gs://bucket[/prefix] (default: STAINLEX_MONITOR_HISTORY, else none)';
