/**
 * How a check stands in the status feed (F50, appendix 2 §G): how its newest run ended, with a slow run told apart from
 * a failed one (ruling X-9).
 */
export enum StatusFeedState {
  /** It passed, on any attempt. */
  passing = 'passing',
  /** An assertion other than response time failed, or there was no answer. */
  failing = 'failing',
  /** Only response-time assertions failed (`OutageLogService.isSlowRun`). */
  slow = 'slow',
  /** It could not run, such as when a variable is unset. Says nothing about the service. */
  skipped = 'skipped',
  /** The run's deadline came first. Says nothing about the service. */
  notRun = 'notRun',
}
