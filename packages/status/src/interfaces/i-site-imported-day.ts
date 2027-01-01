/** The downtime of whole days that came from another status page (F50, design part 2 §8.4). */
export interface ISiteImportedDay {
  /** The day, `YYYY-MM-DD`; of several days the first. */
  day: string;
  /**
   * How many days next to each other this holds for, each by itself; left out for one. Most days have no downtime, and 90 entries
   * for each of 1,100 components would weigh ten times as much as everything else.
   */
  dayCount?: number;
  /** How long it was a major outage on each, in seconds. */
  majorSeconds: number;
  /** How long it was a partial outage on each, in seconds. */
  partialSeconds: number;
}
