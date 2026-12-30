import type { IIncident } from '@stainlex/status';

import type { IIncidentScreenView } from './i-incident-screen-view.js';

/** A form that was sent from the screen of one incident. */
export interface IIncidentRequest {
  /** The form. */
  form: FormData;
  /** Who sent it, and the page as it is now. */
  view: IIncidentScreenView;
  /** The incident as it is now. */
  incident: IIncident;
}
