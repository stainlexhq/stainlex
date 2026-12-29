/** What the clock does to a planned downtime (F50, design part 2 §8.2). */
export enum DowntimeStep {
  /** It goes to "in progress". */
  start = 'start',
  /** It goes to "completed". */
  end = 'end',
}
