import type { IIncidentScreenView } from './i-incident-screen-view.js';
import type { IPersonZone } from './i-person-zone.js';

/** What the downtime screens draw from: who looks, in which zone, and the page as it is now. */
export interface IDowntimeScreenView extends IIncidentScreenView {
  /** The zone in which the person types and reads times. */
  zone: IPersonZone;
}
