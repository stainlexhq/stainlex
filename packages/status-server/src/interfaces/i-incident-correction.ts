import type { IIncident, IIncidentUpdate } from '@stainlex/status';

import type { IIncidentScreenView } from './i-incident-screen-view.js';

/** What a person corrects on the page (F50, SP-33, SP-37). */
export interface IIncidentCorrection {
  /** Who corrects it, and the page. */
  view: IIncidentScreenView;
  /** The incident. */
  incident: IIncident;
  /** The update to correct; `null` for the name, the start and the impact of the incident itself. */
  update: IIncidentUpdate | null;
}
