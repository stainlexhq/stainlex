import type { ComponentStatus } from '@stainlex/status';

import type { IStatuspageComponent, IStatuspageComponentGroup } from './i-statuspage-component.js';
import type {
  IStatuspageAffectedComponent,
  IStatuspageIncident,
  IStatuspageIncidentUpdate,
} from './i-statuspage-incident.js';
import type { IStatuspageMetric } from './i-statuspage-metric.js';
import type { IStatuspagePage } from './i-statuspage-page.js';
import type { IStatuspageSubscriber } from './i-statuspage-subscriber.js';
import type { IStatuspageTemplate } from './i-statuspage-template.js';

// What the import uses of each thing in the staging table, whichever service it is from (F50, task 1906). The shapes are
// Statuspage's, which are those of our own API too (D252): its reader keeps whole answers, and another one fills in these fields.

/** The settings of a page that everything after the reading needs. */
type NeededPageFields = Pick<
  IStatuspagePage,
  | 'css_link_color'
  | 'favicon_logo'
  | 'headline'
  | 'id'
  | 'ip_restrictions'
  | 'name'
  | 'page_description'
  | 'support_url'
  | 'transactional_logo'
  | 'url'
  | 'viewers_must_be_team_members'
>;

/** Those of which only the report says something. */
type ReportedPageFields = Pick<
  IStatuspagePage,
  | 'email_logo'
  | 'hero_cover'
  | 'notifications_email_footer'
  | 'notifications_from_email'
  | 'twitter_logo'
  | 'twitter_username'
>;

/** What of a page stays at its service, by the names that the service has for it. */
export interface IStagedPageNotes {
  /** The places in which the team has CSS or HTML of its own. */
  customCode: readonly string[];
  /** The languages beside the first one. */
  otherLanguages: readonly string[];
  /** The pictures that are the service's own, since the team chose none. */
  usualImages: readonly string[];
}

/** The settings of a page. */
export interface IStagedPage extends NeededPageFields, Partial<ReportedPageFields> {
  /** `null` when the service does not give it: then the page here keeps its own. */
  hidden_from_search: boolean | null;
  /** As `hidden_from_search`. */
  time_zone: string | null;
  /** Whether people can subscribe by email; `null` when the service does not say. */
  allow_email_subscribers: boolean | null;
  /** The same of feeds. */
  allow_rss_atom_feeds: boolean | null;
  /** Where readers find it at its service; `null` when that is no address. Left out where nothing is asked for there. */
  address?: string | null;
  /** Left out by a service of which the report says it for every page. */
  notes?: IStagedPageNotes;
}

/** A component. A group among them has `group: true`, and is left out. */
export type StagedComponent = Pick<
  IStatuspageComponent,
  | 'created_at'
  | 'description'
  | 'group'
  | 'group_id'
  | 'id'
  | 'name'
  | 'only_show_if_degraded'
  | 'position'
  | 'showcase'
  | 'start_date'
  | 'status'
  | 'updated_at'
>;

/** A group of components. */
export type StagedComponentGroup = Pick<
  IStatuspageComponentGroup,
  'created_at' | 'description' | 'id' | 'name' | 'position' | 'updated_at'
>;

/** What an update changed about one component. */
interface IStagedAffectedComponent extends Pick<
  IStatuspageAffectedComponent,
  'code' | 'new_status' | 'old_status'
> {
  /** How much of the time counts as down, in per cent, when the team said so. Here the status decides, so the report names it. */
  own_percentage?: number;
}

/** An update of an incident. */
export interface IStagedIncidentUpdate extends Pick<
  IStatuspageIncidentUpdate,
  'body' | 'created_at' | 'display_at' | 'id' | 'status'
> {
  affected_components: readonly IStagedAffectedComponent[] | null;
}

/** An incident or a planned maintenance. */
export interface IStagedIncident extends Pick<
  IStatuspageIncident,
  | 'auto_transition_to_maintenance_state'
  | 'auto_transition_to_operational_state'
  | 'created_at'
  | 'id'
  | 'impact'
  | 'impact_override'
  | 'metadata'
  | 'name'
  | 'postmortem_body'
  | 'postmortem_published_at'
  | 'resolved_at'
  | 'scheduled_auto_completed'
  | 'scheduled_auto_in_progress'
  | 'scheduled_for'
  | 'scheduled_until'
  | 'status'
  | 'updated_at'
> {
  /** Newest first. */
  incident_updates: readonly IStagedIncidentUpdate[];
  /** With the status that each has now. */
  components: ReadonlyArray<Pick<IStatuspageComponent, 'id' | 'status'>>;
  /** Whether it has a postmortem that was not found on its public page. Its text is not here; the one that the page here has stays. */
  is_postmortem_unproven?: boolean;
  /** Whether it is a maintenance that comes again and again. Only this one comes over. */
  is_repeated?: boolean;
}

/** From when to when a component did not work, of a service that lists that. */
export interface IStagedOutage {
  componentId: string;
  /** The incident that says so; `null` without one, as for a maintenance. */
  incidentId: string | null;
  status: ComponentStatus;
  startedAt: string;
  /** `null` while it goes on. */
  endedAt: string | null;
}

/** What is known of a postmortem that a service gave. */
export interface IStagedPostmortem {
  /** The name of its incident. */
  name: string;
  /** When it was changed last: another one is looked at anew. */
  updatedAt: string;
  /** Whether the public page shows it. Else it stays behind. */
  isPublic: boolean;
}

/** Something of which only the name is told: an announcement, or a component that the public page does not show. */
export interface IStagedNamedThing {
  id: string;
  name: string;
}

/** The components and groups that the public page of a service shows. */
export interface IStagedPublicComponents {
  ids: readonly string[];
}

/** A template for incidents. */
export interface IStagedTemplate extends Pick<
  IStatuspageTemplate,
  'body' | 'group_id' | 'id' | 'name' | 'should_send_notifications' | 'title' | 'update_status'
> {
  components: ReadonlyArray<Pick<IStatuspageComponent, 'id'>>;
}

/** A metric, of which only the name is told. */
export type StagedMetric = Pick<IStatuspageMetric, 'id' | 'name'>;

/** Somebody who is subscribed, or has left. */
export type StagedSubscriber = Pick<
  IStatuspageSubscriber,
  | 'components'
  | 'created_at'
  | 'display_phone_number'
  | 'email'
  | 'endpoint'
  | 'id'
  | 'mode'
  | 'phone_country'
  | 'phone_number'
  | 'quarantined_at'
>;
