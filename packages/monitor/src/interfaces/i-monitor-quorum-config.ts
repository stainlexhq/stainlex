/**
 * The `quorum:` of `monitors/config.yml` (F48, M17 appendix §B, design 2 §7.5): how many locations must fail a check
 * before it alerts.
 */
export interface IMonitorQuorumConfig {
  /** Failing locations needed to alert, 1 to 19; 1, the default, is each location alerting on its own. */
  minFailingLocations: number;
}
