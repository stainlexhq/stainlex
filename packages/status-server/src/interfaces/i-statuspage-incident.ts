import type { IJsonObject } from './i-json-value.js';
import type { IStatuspageComponent } from './i-statuspage-component.js';

/** What an update changed about one component. */
export interface IStatuspageAffectedComponent {
  /** The component's id. */
  code: string;
  /** Its name, which begins with that of its group. */
  name: string;
  old_status: string;
  new_status: string;
}

/** An update of an incident: `IncidentUpdate` of the [REST API reference](https://developer.statuspage.io/) (raw 18). */
export interface IStatuspageIncidentUpdate {
  id: string;
  incident_id: string;
  status: string;
  /** As it was typed: Markdown, HTML, or what looks like it. */
  body: string;
  created_at: string;
  updated_at: string;
  /** The time the page shows for it. */
  display_at: string;
  affected_components: IStatuspageAffectedComponent[] | null;
  deliver_notifications: boolean;
  custom_tweet: string | null;
  tweet_id: string | null;
  twitter_updated_at: string | null;
  wants_twitter_update: boolean;
}

/**
 * An incident or a planned maintenance: `Incident` of the [REST API reference](https://developer.statuspage.io/)
 * (version 1.0.0, retrieved 2026-12-30), as a trial page gave it (raw 18 §5).
 *
 * @remarks
 * The list and the single answer differ, so what only one of them has is optional here.
 */
export interface IStatuspageIncident {
  id: string;
  page_id: string;
  name: string;
  /** `postmortem` in the list where the single answer says `resolved`, once there is a published postmortem. */
  status: string;
  impact: string;
  impact_override: string | null;
  /** Of an incident that was typed in afterwards, its day. */
  created_at: string;
  updated_at: string;
  /** Only in the list. Of an incident that was typed in afterwards, **the time of the typing**, not of the incident. */
  started_at?: string;
  monitoring_at: string | null;
  resolved_at: string | null;
  scheduled_for: string | null;
  scheduled_until: string | null;
  scheduled_auto_in_progress: boolean;
  scheduled_auto_completed: boolean;
  scheduled_remind_prior: boolean;
  scheduled_reminded_at: string | null;
  /** This and the next three: only in the single answer, and `null` for an incident. */
  auto_transition_to_maintenance_state?: boolean | null;
  auto_transition_to_operational_state?: boolean | null;
  auto_transition_deliver_notifications_at_start?: boolean | null;
  auto_transition_deliver_notifications_at_end?: boolean | null;
  reminder_intervals: string | null;
  metadata: IJsonObject | null;
  shortlink: string;
  /** Newest first. */
  incident_updates: IStatuspageIncidentUpdate[];
  components: IStatuspageComponent[];
  /** **Also a draft that nobody has published:** only the time of publishing tells. */
  postmortem_body: string | null;
  postmortem_body_last_updated_at: string | null;
  /** The reference calls it a boolean; it is a time. */
  postmortem_published_at: string | null;
  postmortem_ignored: boolean;
  postmortem_notified_subscribers: boolean;
  postmortem_notified_twitter: boolean;
}
