/** The downtime of one whole day that came from another status page (F50, design part 2 §8.4). */
export interface ISiteImportedDay {
  /** The day, `YYYY-MM-DD`. */
  day: string;
  /** How long it was a major outage, in seconds. */
  majorSeconds: number;
  /** How long it was a partial outage, in seconds. */
  partialSeconds: number;
}
