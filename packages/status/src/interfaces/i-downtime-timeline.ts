import type { IComponentClaim } from './i-component-claim.js';
import type { IDowntime } from './i-downtime.js';

/** What follows from the updates of a planned downtime and its window (F50, appendix 2 §I). */
export interface IDowntimeTimeline extends Pick<
  IDowntime,
  'state' | 'isBackfilled' | 'startedAt' | 'monitoringAt' | 'resolvedAt' | 'updates' | 'steps'
> {
  /** What it claimed for each component, and when. */
  claims: readonly IComponentClaim[];
}
