/** A date and a time in a form, as a person left them (F50, look guide §8.1). */
export interface ITypedTime {
  /** The date as typed, or as we write the day that was chosen of a date with two readings. */
  dateText: string;
  /** The time as typed. */
  timeText: string;
}
