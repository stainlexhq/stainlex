import type { IClaimedStatus } from './i-claimed-status.js';
import type { IIncident } from './i-incident.js';
import type { IIncidentUpdate } from './i-incident-update.js';

/** The fields SQLite holds as 0 or 1. */
type SwitchField = 'isAutomatic' | 'isBackfilled';

/** An incident as a query gives it (F50, appendix §A). */
export interface IIncidentRow
  extends Omit<IIncident, SwitchField | 'components' | 'updates'>, Record<SwitchField, number> {}

/** An update as a query gives it (F50, appendix §A). */
export interface IIncidentUpdateRow extends Omit<
  IIncidentUpdate,
  'isPublic' | 'isTellingWanted' | 'components'
> {
  /** The incident it belongs to. */
  readonly incidentId: string;
  /** 1 when readers see it. */
  readonly isPublic: number;
  /** 1 when its maker wants people told. */
  readonly isTellingWanted: number;
  /** The components as JSON. */
  readonly componentsJson: string;
}

/** What an incident says of a component, as a query gives it. */
export interface IIncidentComponentRow extends IClaimedStatus {
  /** The incident. */
  readonly incidentId: string;
}

/** What belongs to several incidents or downtimes besides their rows, by their ids. */
export interface IIncidentParts {
  /** Their components. */
  components: ReadonlyMap<string, readonly IIncidentComponentRow[]>;
  /** Their updates, in the order of their times. */
  updates: ReadonlyMap<string, readonly IIncidentUpdateRow[]>;
}
