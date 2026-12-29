import type { IIncident } from './i-incident.js';
import type { IIncidentUpdate } from './i-incident-update.js';

/** The fields SQLite holds as 0 or 1. */
type SwitchField = 'isAutomatic' | 'isBackfilled';

/** An incident as a query gives it (F50, appendix §A). */
export interface IIncidentRow
  extends Omit<IIncident, SwitchField | 'components' | 'updates'>, Record<SwitchField, number> {}

/** An update as a query gives it (F50, appendix §A). */
export interface IIncidentUpdateRow extends Omit<IIncidentUpdate, 'isPublic' | 'components'> {
  /** 1 when readers see it. */
  readonly isPublic: number;
  /** The components as JSON. */
  readonly componentsJson: string;
}
