import type { ComponentStatus } from '../enums/component-status.enum.js';

/** A component in the `/api/v2` files, with Statuspage's keys (F50, raw 15 §9.2). A group is one too. */
export interface IApiV2Component {
  /** Its id. */
  id: string;
  /** Its name. */
  name: string;
  /** What the page shows for it. */
  status: ComponentStatus;
  /** When it was made; `null` for a group, of which we do not have it. */
  created_at: string | null;
  /** When its own fields were last changed; `null` for a group. */
  updated_at: string | null;
  /** Its place in its group or on the page. */
  position: number;
  /** What it is, if somebody wrote it. */
  description: string | null;
  /** Whether the page shows its uptime. */
  showcase: boolean;
  /** The first day that counts for its uptime, `YYYY-MM-DD`. */
  start_date: string | null;
  /** The group it is in. */
  group_id: string | null;
  /** The page it is on. */
  page_id: string;
  /** Whether it is a group. */
  group: boolean;
  /** Whether the page hides it while it works. A reader that lists components decides for itself. */
  only_show_if_degraded: boolean;
  /** The ids of its components, in the page's order. Only a group has this key. */
  components?: string[];
}
