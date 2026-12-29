import type { ISiteEventComponent } from './i-site-event-component.js';

/** A row of `incidentComponent` as the public model's query gives it (F50, appendix §A). */
export interface ISiteEventComponentRow extends Omit<ISiteEventComponent, 'name'> {
  /** The event it belongs to. */
  eventId: string;
}
