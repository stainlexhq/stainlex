/** What one attempt to tell the team came to (F50, design part 1 §3). */
export interface ITeamAlertOutcome {
  /** Whether the channel took the message. */
  isDelivered: boolean;
  /** Why it did not, with every address and secret removed; `null` when it did. */
  reason: string | null;
}
