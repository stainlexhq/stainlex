/** What becomes of the people who were added while Statuspage let a team add somebody without asking them (F50, the move). */
export enum OldSubscriberChoice {
  /** They get status updates, as before. */
  keep = 'keep',
  /** Each is asked once by email, and gets nothing else before they say yes. */
  ask = 'ask',
}
