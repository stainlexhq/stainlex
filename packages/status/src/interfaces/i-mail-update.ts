/** One update as a mail shows it. */
export interface IMailUpdate {
  /** What stands over it: its time, and before that its state where the update is not the one the mail is about. */
  heading: string;
  /** Its text, in Markdown as the team wrote it. */
  text: string;
}
