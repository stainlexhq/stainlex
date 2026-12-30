import type { ComponentStatus } from '../enums/component-status.enum.js';
import type { IComponentClaim } from './i-component-claim.js';
import type { IIncident } from './i-incident.js';

/** What follows from the updates of an incident and the time it started (F50, design part 1 §4.3, appendix 2 §I). */
export interface IIncidentTimeline extends Pick<
  IIncident,
  'state' | 'isBackfilled' | 'monitoringAt' | 'resolvedAt' | 'components' | 'updates'
> {
  /** What it claimed for each component, and when; nothing for one that was never public. */
  claims: readonly IComponentClaim[];
  /** What it said of all its components, from its start and after each update; its impact is worked out from it. */
  saidStatuses: ReadonlyArray<readonly ComponentStatus[]>;
}
