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
  | 'allow_email_subscribers'
  | 'allow_rss_atom_feeds'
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

/** The settings of a page. */
export interface IStagedPage extends NeededPageFields, Partial<ReportedPageFields> {
  /** `null` when the service does not give it: then the page here keeps its own. */
  hidden_from_search: boolean | null;
  /** As `hidden_from_search`. */
  time_zone: string | null;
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
type StagedAffectedComponent = Pick<
  IStatuspageAffectedComponent,
  'code' | 'new_status' | 'old_status'
>;

/** An update of an incident. */
export interface IStagedIncidentUpdate extends Pick<
  IStatuspageIncidentUpdate,
  'body' | 'created_at' | 'display_at' | 'id' | 'status'
> {
  affected_components: readonly StagedAffectedComponent[] | null;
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
