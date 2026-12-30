/** One of the two days a typed date can mean (F50, look guide §8.1). */
export interface IPossibleDay {
  /** The day as `YYYY-MM-DD`, which is read as this day when it comes back as the typed date. */
  readonly day: string;
  /** The day in words, such as `10 January 2027`. */
  readonly label: string;
}
