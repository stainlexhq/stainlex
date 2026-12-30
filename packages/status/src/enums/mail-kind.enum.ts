/** The kinds of mail about an event (F50, task 1792), which differ in what they say first. */
export enum MailKind {
  /** The first update of an incident. */
  newIncident = 'newIncident',
  /** Any later update of an incident or of planned downtime. */
  update = 'update',
  /** An incident is over. */
  resolved = 'resolved',
  /** Downtime is planned. */
  planned = 'planned',
  /** Downtime starts soon. */
  reminder = 'reminder',
  /** Downtime has begun. */
  begun = 'begun',
  /** Downtime is over. */
  ended = 'ended',
  /** Downtime will not happen. */
  cancelled = 'cancelled',
}
