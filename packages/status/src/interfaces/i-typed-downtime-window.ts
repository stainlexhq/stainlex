/** When downtime is, as the fields of its form hold it (F50, look guide §8.1). */
export interface ITypedDowntimeWindow {
  /** The date of the start as typed. */
  startDate: string;
  /** The time of the start as typed. */
  startTime: string;
  /** Which one is meant of a start that happens twice: `first` or `second`. */
  which: string;
  /** How long it is, such as `1 hour`. */
  length: string;
}
