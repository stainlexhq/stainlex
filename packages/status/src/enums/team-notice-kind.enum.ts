/** What the team is told of incidents and downtime (F50, design part 2 §6.5, §7 and §8.2). */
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
  /** A draft waits for somebody to publish or to dismiss it. */
  draftWaiting = 'draftWaiting',
  /** A draft was withdrawn, because the failure was over before anybody published it. */
  draftWithdrawn = 'draftWithdrawn',
  /** An incident was published, opened again or resolved without a person. */
  automaticIncident = 'automaticIncident',
  /** All checks of an open incident pass again. */
  checksPassing = 'checksPassing',
}
