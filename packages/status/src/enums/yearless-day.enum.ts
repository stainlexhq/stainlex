/** Which day is meant by one typed without its year, such as `28 Dec` (F50, look guide §8.1). Today counts for both. */
export enum YearlessDay {
  /** The next such day, for what is still to come, such as downtime. */
  next = 'next',
  /** The latest such day, for what has happened, such as the start of an incident. */
  latest = 'latest',
}
