import type { IncidentImpact } from '../enums/incident-impact.enum.js';
import type { PublicEventState } from '../enums/public-event-state.enum.js';
import type { IApiV2Component } from './i-api-v2-component.js';
import type { IApiV2Update } from './i-api-v2-update.js';

/** The states Statuspage has (raw 15 §9.2). It has none for a cancelled maintenance, and one more for a postmortem. */
export type ApiV2EventStatus = Exclude<PublicEventState, PublicEventState.cancelled> | 'postmortem';

/** What an incident and a maintenance share in the `/api/v2` files, with Statuspage's keys (F50, raw 15 §9.2). */
export interface IApiV2Event {
  /** Its id. */
  id: string;
  /** Its name. */
  name: string;
  /** Where it stands. */
  status: ApiV2EventStatus;
  /** When it came on the page. */
  created_at: string;
  /** When it was last changed. */
  updated_at: string;
  /** When it was first only watched, or a maintenance checked. */
  monitoring_at: string | null;
  /** When it ended. */
  resolved_at: string | null;
  /** How bad it is. */
  impact: IncidentImpact;
  /** The address of its own page. */
  shortlink: string;
  /** When it began. */
  started_at: string;
  /** The page it is on. */
  page_id: string;
  /** Its updates, newest first. */
  incident_updates: IApiV2Update[];
  /** The components it names that are still on the page, as they are now. */
  components: IApiV2Component[];
}
