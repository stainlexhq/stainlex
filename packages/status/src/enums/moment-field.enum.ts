/** The moments a maker can set, by the name of their field (F50, design part 1 §5.4). */
export enum MomentField {
  /** When an incident began. */
  startedAt = 'startedAt',
  /** The time of an update. */
  displayAt = 'displayAt',
  /** The planned start of a downtime. */
  scheduledFor = 'scheduledFor',
  /** The planned end of a downtime. */
  scheduledUntil = 'scheduledUntil',
  /** The first day that counts for a component. */
  startDate = 'startDate',
}
