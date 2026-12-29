import type { IncidentState } from '../enums/incident-state.enum.js';
import type { IDowntimeListEntry } from './i-downtime-list-entry.js';

/** Which planned downtime a list asks for (F50, design appendix §D, screen 5). */
export interface IDowntimeListQuery {
  /** The states it may be in. */
  states: readonly IncidentState[];
  /** The most there may be. */
  limit: number;
  /** Whether the latest window comes first, as in a list of what is over; else the soonest does. */
  isLatestFirst: boolean;
  /** The last one of the list before this one, to go on after it; left out for the first list. */
  after?: Pick<IDowntimeListEntry, 'id' | 'scheduledFor'>;
}
