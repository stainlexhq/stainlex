/** What the team wrote about an incident afterwards (F50, SP-44). */
export interface ISitePostmortem {
  /** Its text, in Markdown. */
  text: string;
  /** When it was published. */
  publishedAtMs: number;
}
