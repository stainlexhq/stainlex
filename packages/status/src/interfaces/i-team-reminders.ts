/**
 * What the team was already told of one incident or downtime (F50, design part 2 §7, appendix §A, column
 * `teamRemindersJson`). Other parts keep more in the same column, which stays as it is.
 */
export interface ITeamReminders {
  /** The hours after which the team was reminded that the incident is open. */
  open?: readonly number[];
  /** Since when the incident was open then, in milliseconds since 1970: after it is opened again, the hours count anew. */
  openSince?: number;
  /** The planned start of which the team was told beforehand. A downtime that is moved is told again. */
  startToldFor?: number;
  /** The planned end at which the checks still failed, so that the downtime went on. */
  endHeldFor?: number;
  /** The planned end at which the team was asked what to do about that. */
  endAskedFor?: number;
  /** The planned time of the last step of which the team was told that it waits. */
  waitingToldFor?: number;
  /** The steps of which the team was told that they were missed. */
  missedTold?: readonly string[];
}
