import type { ComponentStatus } from '../enums/component-status.enum.js';

/** What an open incident, or downtime that is going on, says about one component (F50, design part 1 §4.3). */
export interface IIncidentClaim {
  /** The component. */
  componentId: string;
  /** The status it claims for it. */
  status: ComponentStatus;
  /** The incident or the downtime. */
  incidentId: string;
  /** Which of the two it is. */
  kind: 'incident' | 'maintenance';
  /** Its title. */
  name: string;
}
