/** One message to the team, such as a draft that waits or a part that stopped (F50, design part 1 §3). */
export interface ITeamAlert {
  /** What happened, in one line: the subject of an email. */
  title: string;
  /** The rest, as plain text. */
  text: string;
  /** Where in the admin to act on it; `null` when there is nothing to open. */
  link: string | null;
}
