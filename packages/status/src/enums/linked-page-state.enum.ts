/**
 * What a status page says about itself, as the status page that links to it shows it (F50, hub design H3.2 and H4.3): the
 * values of the `state` column of `linkedPageRead`.
 */
export enum LinkedPageState {
  /** Everything works. */
  operational = 'operational',
  /** An incident is open and says nothing of how bad it is. */
  openIncident = 'openIncident',
  /** Something is slower or worse than usual. */
  degraded = 'degraded',
  /** Part of it does not work. */
  partialOutage = 'partialOutage',
  /** Most of it does not work. */
  majorOutage = 'majorOutage',
  /** Planned downtime is running. */
  underMaintenance = 'underMaintenance',
  /** The page has not been read well for five minutes: nothing is known. Worked out when the page is made, never stored. */
  unknown = 'unknown',
}
