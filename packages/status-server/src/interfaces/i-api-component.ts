import type { ComponentStatus } from '@stainlex/status';

/** What the answer of every call that changes the page has beside the thing itself (F50, design part 3 §16.2). */
export interface IApiChangeResult {
  /** Why readers do not get what was saved, and what helps; `null` when it is published as usual. */
  publishing_problem: string | null;
}

/** What the answer of a call that changes an incident or a downtime has besides. */
export interface IApiIncidentChangeResult extends IApiChangeResult {
  /** How many people get an email about the change; `null` while no status update goes out by email. */
  people_told: number | null;
}

/**
 * A component as the API gives it: `Component` of the [REST API reference](https://developer.statuspage.io/) (version
 * 1.0.0, retrieved 2026-12-29).
 *
 * @remarks
 * The reference marks no key as one that can be `null`. That `group_id`, `description`, `automation_email` and
 * `start_date` are `null` when there is none is UNCONFIRMED for this API; the public one does it for three of them (raw 15
 * §9.2).
 */
export interface IApiComponent {
  /** Its id. */
  id: string;
  /** The page it is on. */
  page_id: string;
  /** The group it is in. */
  group_id: string | null;
  /** When it was made, in ISO 8601 with milliseconds and `Z`, as the reference's examples of a time are. */
  created_at: string;
  /** When its own fields were last changed. */
  updated_at: string;
  /** Whether it is a group. */
  group: boolean;
  /** Its name. */
  name: string;
  /** What it is, if somebody wrote it. */
  description: string | null;
  /** Its place in its group or on the page. */
  position: number;
  /** What the page shows for it. */
  status: ComponentStatus;
  /** Whether the page shows its uptime. */
  showcase: boolean;
  /** Whether the page hides it while it works. */
  only_show_if_degraded: boolean;
  /** The address that sets its status by mail. A page of ours has none, so it is always `null`. */
  automation_email: null;
  /** The first day that counts for its uptime, `YYYY-MM-DD`. */
  start_date: string | null;
}

/**
 * A group as the calls for groups give it: `GroupComponent` of the [REST API
 * reference](https://developer.statuspage.io/) (version 1.0.0, retrieved 2026-12-29).
 */
export interface IApiComponentGroup {
  /** Its id. */
  id: string;
  /** The page it is on. */
  page_id: string;
  /** Its name. */
  name: string;
  /** What it is, if somebody wrote it; that it is `null` otherwise is UNCONFIRMED. */
  description: string | null;
  /** The ids of its components, in their order. The reference calls it a string, but its example is a list of ids. */
  components: string[];
  /** Its place on the page. The reference has a string here, and a number for a component. */
  position: string;
  /** When it was made. */
  created_at: string;
  /** When its texts or its components were last set. */
  updated_at: string;
}
