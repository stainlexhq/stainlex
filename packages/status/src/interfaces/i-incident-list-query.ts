import type { IncidentState } from '../enums/incident-state.enum.js';
import type { IIncidentListEntry } from './i-incident-list-entry.js';

/** Which incidents a list asks for (F50, design appendix §D, screen 3). */
export interface IIncidentListQuery {
  /** The states they may be in. */
  states: readonly IncidentState[];
  /** What their titles have in them, in any mix of capitals; left out for every title. */
  titlePart?: string;
  /** The most there may be. */
  limit: number;
  /** The last one of the list before this one, to go on after it; left out for the first list. */
  after?: Pick<IIncidentListEntry, 'id' | 'startedAt'>;
}
