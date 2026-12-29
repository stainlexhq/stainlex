/** The two kinds of event (F50, appendix §A): the values the `kind` column of `incident` takes. */
export enum EventKind {
  /** Something went wrong. */
  incident = 'incident',
  /** Planned downtime. */
  maintenance = 'maintenance',
}
