import type { IncidentImpact } from '../enums/incident-impact.enum.js';
import type { IncidentOrigin } from '../enums/incident-origin.enum.js';
import type { IncidentState } from '../enums/incident-state.enum.js';
import type { IClaimedStatus } from './i-claimed-status.js';
import type { IIncidentUpdate } from './i-incident-update.js';

/** An incident with its timeline (F50, appendix §A, table `incident`). Times are in milliseconds since 1970. */
export interface IIncident {
  /** Its public id: 12 characters, or up to 40 when it was imported. Its address holds it, so it never changes. */
  id: string;
  /** Where it stands. */
  state: IncidentState;
  /** Its title. */
  name: string;
  /** How bad it is, worked out from its components. */
  impact: IncidentImpact;
  /** What a person said instead; `null` when nobody did. If set, it is what readers see. */
  impactOverride: IncidentImpact | null;
  /** What made it. */
  origin: IncidentOrigin;
  /** Whether the monitor made it and no person has touched it since. */
  isAutomatic: boolean;
  /** Whether it was over before it was on the page. Then nobody is ever told of it. */
  isBackfilled: boolean;
  /** When the trouble began, which can be before the first update. */
  startedAt: number;
  /** When it was written. */
  createdAt: number;
  /** When anything about it was changed last. */
  updatedAt: number;
  /** When readers could first see it; `null` for one that is not public. */
  publishedAt: number | null;
  /** The time of the update that last put it under watch; `null` when none did. */
  monitoringAt: number | null;
  /** When it was resolved, or a draft withdrawn; `null` while it is neither. */
  resolvedAt: number | null;
  /** The team's own data about it, a JSON object; `null` for none. It must not reach a reader of the page. */
  metadataJson: string | null;
  /** The components it is about. After it is resolved they are kept, and claim nothing. */
  components: readonly IClaimedStatus[];
  /** Its updates in the order of their times, those only the team sees included. */
  updates: readonly IIncidentUpdate[];
}
