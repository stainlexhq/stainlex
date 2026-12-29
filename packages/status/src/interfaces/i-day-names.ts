/** A day in the words of one language (F50, look guide §8.1). */
export interface IDayNames {
  /** The weekday in full, such as `Sunday`. */
  readonly weekday: string;
  /** The day of the month without a leading zero. */
  readonly dayOfMonth: string;
  /** The month in full, such as `January`. */
  readonly month: string;
  /** The year. */
  readonly year: string;
}
