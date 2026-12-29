import type { ISiteEventUpdate } from './i-site-event-update.js';

/** A public row of `incidentUpdate` as the public model's query gives it (F50, appendix §A). */
export interface ISiteUpdateRow extends Omit<ISiteEventUpdate, 'components'> {
  /** The event it belongs to. */
  eventId: string;
  /** A list of `IStoredStatusChange` as JSON. */
  componentsJson: string;
}
