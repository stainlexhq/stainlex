/** A listed status page whose last read gave no state, as a query gives it (F50, hub design H3.4). */
export interface ISilentPageRow {
  /** The team's name for it. */
  name: string;
  /** Why, in a sentence of ours. */
  problem: string;
}
