/** What `prune` keeps of one location's history (F48 M17, design §4.6). */
export interface IRunHistoryPrunePolicy {
  /** The oldest UTC day of run records kept, `yyyy-mm-dd`. */
  before: string;
  /** How many failure details are kept per check. */
  failureDetailKept: number;
}
