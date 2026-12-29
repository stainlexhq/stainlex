import type { IDowntimeListEntry } from './i-downtime-list-entry.js';
import type { IDowntimeOverlap } from './i-downtime-overlap.js';
import type { IDowntimeWindow } from './i-downtime-window.js';
import type { IIncidentRow } from './i-incident-row.js';

/** A planned downtime as a query gives it (F50, appendix §A). */
export interface IDowntimeRow extends IIncidentRow, IDowntimeWindow {
  /** The steps as JSON. */
  readonly stepsJson: string;
}

/** An entry of a list of planned downtime as the query gives it. */
export interface IDowntimeListRow extends Omit<IDowntimeListEntry, 'components'> {
  /** The components it is about, as JSON. */
  readonly componentsJson: string;
}

/** An overlapping downtime with one of the shared components, as a query gives it. */
export interface IDowntimeOverlapRow extends Omit<IDowntimeOverlap, 'componentIds'> {
  /** The component. */
  readonly componentId: string;
}
