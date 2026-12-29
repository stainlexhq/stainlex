/** The day and the time a clock on the wall shows (F50, design part 2 §8.1). */
export interface ILocalDayTime {
  /** The day, as `YYYY-MM-DD`. */
  readonly day: string;
  /** The time, as `HH:mm`. */
  readonly time: string;
}
