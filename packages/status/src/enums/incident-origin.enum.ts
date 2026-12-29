/** What made an incident (F50, appendix §A): the values the `origin` column of `incident` takes. */
export enum IncidentOrigin {
  /** A person, on a screen or through the API. */
  person = 'person',
  /** The monitor's checks. */
  monitor = 'monitor',
  /** An alert from another tool. */
  alert = 'alert',
  /** A command that ran without the admin. */
  emergency = 'emergency',
  /** An import from another status page. */
  import = 'import',
}
