/**
 * What a check file says about the check, as a run history keeps it (ruling R35): the run record's check carries
 * them from the run report, and the summary keeps the newest run's.
 *
 * @remarks
 * Every field is absent when the check file does not say it, and in history written before R35.
 */
export interface IRunHistoryCheckFacts {
  /** The check file's path, redacted. */
  file?: string;
  /** The check file's `description`, redacted. */
  description?: string;
  /** The schedule as written: `every 5m` or `cron <expression>`. */
  schedule?: string;
  /** The `alerts:` channel names the check file lists, redacted; the default channels apply when absent. */
  alerts?: string[];
}
