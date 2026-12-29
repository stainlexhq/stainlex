/** One thing about a part that the team must hear of, such as one location that is silent, while the rest works. */
export interface IPartTrouble {
  /** What it is about, in the words of the message; the team hears once of each. */
  subject: string;
  /** The code of the log line, such as `Status/FeedQuiet`. */
  code: string;
  /** What is wrong and what to do, in a sentence or two; addresses are taken out of it. */
  reason: string;
}
