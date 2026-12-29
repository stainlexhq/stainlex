import type { IncidentState } from '../enums/incident-state.enum.js';

/** Which incidents and planned downtime a list of whole ones asks for (F50, design appendix §D). */
export interface IEventQuery {
  /** The states they may be in. They also decide between incidents and downtime, whose states are not the same. */
  states: readonly IncidentState[];
  /** A text that their name, their state, their postmortem or one of their public updates holds, in any case. */
  text?: string;
  /** How many come before the first one. */
  offset: number;
  /** The most there may be. */
  limit: number;
}
