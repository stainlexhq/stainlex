/** A link in a mail. */
export interface IMailLink {
  /** What it says. */
  label: string;
  /** Where it goes: always the status page's own host or its subscriber port, never a tracker. */
  url: string;
}
