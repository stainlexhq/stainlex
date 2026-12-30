import type { IncidentImpact } from '../enums/incident-impact.enum.js';

/** What a person can set on an incident itself (F50, SP-29, SP-37). */
export interface IIncidentFields {
  /** Its title. */
  name: string;
  /** How bad it is, if a person says so; `null` to have it worked out. */
  impactOverride: IncidentImpact | null;
  /** When the trouble began. When it ended is the time of the update that resolved it. */
  startedAt: number;
  /** The team's own data about it, a JSON object; `null` for none. */
  metadataJson: string | null;
}
