/**
 * How one check is judged across locations (F48 M17, design 2 §7.5 steps 1 and 2).
 */
export interface IQuorumRule {
  /** This run's location, which this run's own result is counted for. */
  location: string;
  /** How old another location's newest result may be and still count: twice the larger of the check's and the runner's interval. */
  windowMs: number;
  /** `quorum.minFailingLocations`. */
  minFailingLocations: number;
}
