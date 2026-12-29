import type { IIncidentClaim } from '@stainlex/status';

import type { IDowntimeScreenView } from './i-downtime-screen-view.js';

/** What Home draws from: who looks, in which zone, and the page as it is now. */
export interface IHomeView extends IDowntimeScreenView {
  /** What open incidents and running downtime say about components. */
  claims: readonly IIncidentClaim[];
}
