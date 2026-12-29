/** The days a page's uptime covers (F50, design part 2 §8.4), cut in the page's time zone. */
export interface ISiteDays {
  /** The oldest day, `YYYY-MM-DD`. */
  firstDay: string;
  /** The newest day, which was today when the model was made. */
  lastDay: string;
}
