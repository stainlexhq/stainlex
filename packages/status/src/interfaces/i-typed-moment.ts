/** A date and a time as a person typed them (F50, look guide §8.1). */
export interface ITypedMoment {
  /** The date, such as `10 Jan 2027` or `tomorrow`; also `YYYY-MM-DD`, which is how a chosen day comes back. */
  readonly dateText: string;
  /** The time, such as `22:00` or `10 pm`. */
  readonly timeText: string;
  /** Whether the second was chosen of a time that happens twice. Without effect on a time that happens once. */
  readonly isSecond: boolean;
}
