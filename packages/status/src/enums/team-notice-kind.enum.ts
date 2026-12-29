/** What the clock tells the team (F50, design part 2 §7 and §8.2). */
export enum TeamNoticeKind {
  /** An incident is open for long. */
  incidentOpen = 'incidentOpen',
  /** Downtime starts in three hours. */
  downtimeSoon = 'downtimeSoon',
  /** Downtime is not finished, because checks still fail. */
  downtimeHeld = 'downtimeHeld',
  /** Steps were taken late, or downtime was never started. */
  downtimeMissed = 'downtimeMissed',
  /** Steps wait until changes made without the admin are taken in. */
  stepsWaiting = 'stepsWaiting',
}
