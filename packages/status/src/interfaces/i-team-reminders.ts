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
  /** The minutes after which the team was told that the draft waits. */
  draft?: readonly number[];
  /** Since when the draft waited then, in milliseconds since 1970: after it comes back, the minutes count anew. */
  draftSince?: number;
  /** The end of the failure over which the draft was withdrawn, once the team knows. */
  withdrawnToldFor?: number;
  /** That the draft waits only for the catch-up, and is then published by itself (design part 2 §6.6). */
  isWaitingForCatchUp?: boolean;
  /** When the monitor wrote the last update that the team knows of, of an incident that is published by itself. */
  automaticToldFor?: number;
  /** When it was suggested to resolve the incident, because all checks pass. */
  suggestedAt?: number;
}
