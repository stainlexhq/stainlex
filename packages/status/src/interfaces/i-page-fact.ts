/** One fact under the headline, such as "Started 09:12 EST" (F50 look §4). */
export interface IPageFact {
  /** What it says. */
  label: string;
  /** What it is. */
  value: string;
  /** Whether it is a figure, such as a time, which has the figures' typeface. */
  isFigure: boolean;
}
