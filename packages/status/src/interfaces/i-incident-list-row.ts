import type { IIncidentListEntry } from './i-incident-list-entry.js';

/** An entry of a list of incidents as the query gives it. */
export interface IIncidentListRow extends Omit<IIncidentListEntry, 'components'> {
  /** The components it is about, as JSON. */
  readonly componentsJson: string;
}
