/**
 * A component: `Component` of the [REST API reference](https://developer.statuspage.io/) (version 1.0.0, retrieved
 * 2026-12-30), as a trial page gave it (raw 18).
 */
export interface IStatuspageComponent {
  id: string;
  page_id: string;
  /** The group it is in. */
  group_id: string | null;
  created_at: string;
  updated_at: string;
  /** Whether this is a group, which has the worst status of its parts. */
  group: boolean;
  name: string;
  description: string | null;
  /** Within its group, or on the page. */
  position: number;
  status: string;
  /** Whether its uptime is shown. Without it, the uptime cannot be read. */
  showcase: boolean;
  only_show_if_degraded: boolean;
  /** Whoever writes to this address changes the component: a secret. A group has none. */
  automation_email?: string | null;
  /** `YYYY-MM-DD`; `null` for a group. */
  start_date: string | null;
}

/** A group: `GroupComponent` of the reference. The reference calls `components` a text; it is a list of ids. */
export interface IStatuspageComponentGroup {
  id: string;
  page_id: string;
  name: string;
  description: string | null;
  components: string[];
  position: number;
  created_at: string;
  updated_at: string;
}

/** What components were down for in all, over some days: `ComponentUptime` of the reference. The days are of the page's zone. */
export interface IStatuspageUptime {
  id: string;
  name: string;
  /** The first day, later than asked for when the component starts later. */
  range_start: string;
  range_end: string;
  uptime_percentage: number;
  /** In seconds. */
  major_outage: number;
  /** In seconds. */
  partial_outage: number;
  /** The incidents of those days; `null` when they were not asked for. */
  related_events: IStatuspageRelatedEvent[] | null;
  warnings: string[];
}

/** An incident of the days of an uptime. */
export interface IStatuspageRelatedEvent {
  id: string;
}
