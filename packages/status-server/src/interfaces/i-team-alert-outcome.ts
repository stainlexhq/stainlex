/** What one attempt to tell the team came to (F50, design part 1 §3). */
export interface ITeamAlertOutcome {
  /** Whether the channel took the message, for at least one person where it sends one to each. */
  isDelivered: boolean;
  /** Why somebody was left out, with every address and secret removed; `null` when nobody was. */
  reason: string | null;
}
