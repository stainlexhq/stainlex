import type { IIncident } from './i-incident.js';

/** One incident in a list of them, without its timeline (F50, design appendix §D, screen 3). */
export interface IIncidentListEntry extends Pick<
  IIncident,
  'id' | 'name' | 'state' | 'impact' | 'impactOverride' | 'startedAt' | 'resolvedAt' | 'components'
> {
  /** The time of its last public update; `null` while it has none. */
  lastUpdateAt: number | null;
}
