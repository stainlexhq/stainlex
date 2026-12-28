/** How often one published file lacks SDK samples, by cause. */
export interface ISampleOmissionCounts {
  /** The methods whose operation the file does not hold. */
  lackingMethods: number;
  /** The operations whose hand-written sample stands in the SDK's place. */
  replacedOperations: number;
  /** The operations whose sample field has a shape nothing can be added to. */
  blockedOperations: number;
}
