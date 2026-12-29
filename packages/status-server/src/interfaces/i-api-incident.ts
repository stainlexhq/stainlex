import type {
  ApiV2EventStatus,
  IApiV2AffectedComponent,
  IncidentImpact,
  IncidentState,
} from '@stainlex/status';

import type { IApiComponent } from './i-api-component.js';
import type { IJsonObject } from './i-json-value.js';

/** Where a draft stands. Only the calls for drafts have these; Statuspage has no drafts. */
export type ApiDraftStatus =
  IncidentState.draft | IncidentState.withdrawn | IncidentState.dismissed;

/**
 * An update as the API gives it: `IncidentUpdate` of the [REST API reference](https://developer.statuspage.io/) (version
 * 1.0.0, retrieved 2026-12-29).
 */
export interface IApiIncidentUpdate {
  /** Its id. */
  id: string;
  /** The incident it belongs to. */
  incident_id: string;
  /** What it changed about components. That it is `null` for nothing is UNCONFIRMED here; the public files do it. */
  affected_components: IApiV2AffectedComponent[] | null;
  /** Its text, in Markdown. */
  body: string;
  /** When it was written. */
  created_at: string;
  /** A text for Twitter, which we do not have. */
  custom_tweet: null;
  /**
   * Whether people are to be told of it, as the call said; without a word of it, they are. **It is stored and nothing more:
   * no mail is sent yet.** An incident that was over when it was written is never told of.
   */
  deliver_notifications: boolean;
  /** The time the page shows for it. */
  display_at: string;
  /** The state the incident had with it. */
  status: ApiV2EventStatus | ApiDraftStatus;
  /** The id of the tweet, which we do not have. */
  tweet_id: null;
  /** When the tweet was changed. */
  twitter_updated_at: null;
  /** When it was last corrected, else when it was written. */
  updated_at: string;
  /** Whether to tweet. */
  wants_twitter_update: false;
}

/**
 * An incident or a planned downtime as the API gives it: `Incident` of the [REST API
 * reference](https://developer.statuspage.io/) (version 1.0.0, retrieved 2026-12-29), with every key it has there.
 *
 * @remarks
 * The reference marks no key as one that can be `null`. That a time that has not come, a text nobody wrote and the window of
 * an incident are `null` is UNCONFIRMED for this API; the public one does it for `monitoring_at` and `resolved_at` (raw 15
 * §9.2). What is `null`, `false` or empty in the type itself is what we do not have, or not yet.
 */
export interface IApiIncident {
  /** Its id. */
  id: string;
  /** The components it names that are still on the page, as they are now. */
  components: IApiComponent[];
  /** When it was written. */
  created_at: string;
  /** How bad it is, as readers see it. UNCONFIRMED: that the override counts here, as it does in the public files. */
  impact: IncidentImpact;
  /** How bad a person says it is. */
  impact_override: IncidentImpact | null;
  /** Its updates, the newest first, as in the public files. */
  incident_updates: IApiIncidentUpdate[];
  /** What other Atlassian products say of it. */
  incident_impacts: readonly [];
  /** The team's own data, as a call sent it; empty when none did. No public file has it. */
  metadata: IJsonObject;
  /** When it was put under watch, or the work of a downtime was done. */
  monitoring_at: string | null;
  /** Its name. */
  name: string;
  /** The page it is on. */
  page_id: string;
  /** The text of its postmortem; postmortems come with a later release. */
  postmortem_body: null;
  /** When that was last changed. */
  postmortem_body_last_updated_at: null;
  /** Whether it will have none. */
  postmortem_ignored: false;
  /** Whether people were told of it. */
  postmortem_notified_subscribers: false;
  /** Whether it was tweeted. */
  postmortem_notified_twitter: false;
  /** When it was published. The reference calls it a boolean, and describes a time. */
  postmortem_published_at: null;
  /** When it ended. */
  resolved_at: string | null;
  /** Whether a downtime ends by itself. */
  scheduled_auto_completed: boolean;
  /** Whether a downtime starts by itself. */
  scheduled_auto_in_progress: boolean;
  /** The planned start of a downtime. */
  scheduled_for: string | null;
  /** Whether people are told of that end. Nobody is yet, whatever was sent. */
  auto_transition_deliver_notifications_at_end: false;
  /** Whether people are told of that start. Nobody is yet, whatever was sent. */
  auto_transition_deliver_notifications_at_start: false;
  /** Whether the components of a downtime are "under maintenance" while it is going on. */
  auto_transition_to_maintenance_state: boolean;
  /** Whether they are released when it ends. */
  auto_transition_to_operational_state: boolean;
  /** Whether people are reminded of a downtime. Nobody is yet, whatever was sent. */
  scheduled_remind_prior: false;
  /** When they were. */
  scheduled_reminded_at: null;
  /** The planned end of a downtime. */
  scheduled_until: string | null;
  /** The address of its own page; `null` for a draft, and when `status.yml` does not say where the page is. */
  shortlink: string | null;
  /** When it began. The reference does not have it, but the public files do. */
  started_at: string;
  /** Where it stands. A cancelled downtime is `completed`, and its last update says that it was cancelled. */
  status: ApiV2EventStatus | ApiDraftStatus;
  /** When it was last changed. */
  updated_at: string;
  /** When the team is reminded of it: `null` is as usual. Another choice is not kept yet. */
  reminder_intervals: null;
}

/** An incident as creating it would make it. It is nowhere, so it has no id and no address. */
export interface IApiIncidentPreview extends Omit<
  IApiIncident,
  'id' | 'shortlink' | 'incident_updates'
> {
  /** It has none yet. */
  id: null;
  /** It has none yet. */
  shortlink: null;
  /** Its first update. */
  incident_updates: Array<
    Omit<IApiIncidentUpdate, 'id' | 'incident_id'> & Record<'id' | 'incident_id', null>
  >;
  /** What readers will see, as HTML: what the admin draws under "Readers will see". */
  html: string;
}
