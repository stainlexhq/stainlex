import type { IncidentState } from '../enums/incident-state.enum.js';
import type { IDowntimeFields } from './i-downtime-fields.js';
import type { IDowntimeUpdateFields } from './i-downtime-update-fields.js';
import type { IDowntimeWindow } from './i-downtime-window.js';

/** What a maker says of a new downtime; every switch left out is on (F50, SP-52, SP-53). */
export interface IDowntimeOpening
  extends
    IDowntimeWindow,
    Pick<IDowntimeFields, 'name'>,
    Partial<Omit<IDowntimeFields, 'name' | keyof IDowntimeWindow>>,
    Omit<IDowntimeUpdateFields, 'state'> {
  /** Its public id, when it was chosen before: a page written without the admin already has it in an address. */
  id?: string;
  /** Its first state; without it, `scheduled`. One that is running already counts from its planned start, if that has passed. */
  state?: IncidentState;
  /** The team's own data about it, a JSON object; `null` for none. */
  metadataJson?: string | null;
}
