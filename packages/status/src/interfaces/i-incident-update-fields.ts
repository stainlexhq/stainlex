import type { IncidentState } from '../enums/incident-state.enum.js';
import type { IClaimedStatus } from './i-claimed-status.js';

/** What a maker says in an update of an incident (F50, SP-30, SP-31, SP-32). */
export interface IIncidentUpdateFields {
  /** The state to go to; without it, the state stays. */
  state?: IncidentState;
  /** The text. A public update needs one; publishing a draft without it takes the draft's. */
  message?: string;
  /** What changes for which component. One that is left out stays as the incident had it. */
  components?: readonly IClaimedStatus[];
  /**
   * The time it counts from, in milliseconds since 1970; without it, now. An earlier one puts it in its place in the
   * timeline, and what follows from the timeline is worked out again.
   */
  displayAt?: number;
  /** Whether people are to be told of it; without it, they are. */
  isTellingWanted?: boolean;
  /** Its public id, when it was chosen before. */
  updateId?: string;
}
