import type { IncidentImpact } from '../enums/incident-impact.enum.js';
import type { IncidentState } from '../enums/incident-state.enum.js';
import type { IIncidentUpdateFields } from './i-incident-update-fields.js';

/** What a maker says of a new incident (F50, SP-29, SP-44). */
export interface IIncidentOpening extends IIncidentUpdateFields {
  /** Its public id, when it was chosen before: a page written without the admin already has it in an address. */
  id?: string;
  /** Its first state. `resolved` is a past incident, which nobody is told of. */
  state: IncidentState;
  /** Its title. */
  name: string;
  /** How bad it is, if a person says so. */
  impactOverride?: IncidentImpact | null;
  /**
   * When the trouble began, in milliseconds since 1970; without it, at the first update. A past incident needs it, and
   * `displayAt` as its end. Its components count as down from here on, in uptime too.
   */
  startedAt?: number;
  /**
   * That a past incident is over now, and nobody says when it was. It then starts and ends at this moment, so it counts for
   * nothing in uptime.
   */
  isOverNow?: boolean;
  /** The team's own data about it, a JSON object. */
  metadataJson?: string | null;
}
