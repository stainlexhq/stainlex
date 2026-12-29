/** How the public store stands, compared with its `publish.json` (F50, design part 1 §5.1). */
export interface IStoreStanding {
  /** The highest serial number known, passes that did not end included; 0 before the first. */
  lastSerial: number;
  /** The files that are not in the store as `publish.json` lists them. */
  changedKeys: string[];
  /** The serial numbers of the passes that need not be remembered: this writer's own, and those stopped long ago. */
  endedSerials: number[];
  /** Whether another writer publishes right now. */
  isOtherAtWork: boolean;
}

/** What a writer knows when it looks at the store (F50, design part 1 §5.1). */
export interface IStandingContext {
  /** The serial numbers of this pass's earlier rounds. */
  ownSerials: ReadonlySet<number>;
  /** The serial number of the last pass the database noted; 0 for a writer without a database. */
  notedSerial: number;
  /** The present moment. */
  nowMs: number;
}
