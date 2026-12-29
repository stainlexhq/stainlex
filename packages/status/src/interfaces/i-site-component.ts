import type { ComponentStatus } from '../enums/component-status.enum.js';
import type { ISiteUptime } from './i-site-uptime.js';

/** A component as the public sees it (F50, SP-8 to SP-14). */
export interface ISiteComponent {
  /** Its id. */
  id: string;
  /** The group it is in; `null` when it stands by itself. */
  groupId: string | null;
  /** Its name. */
  name: string;
  /** What it is, if somebody wrote it. */
  description: string | null;
  /** Its place in its group; without a group, among the groups and the other components without one. */
  position: number;
  /** The first day that counts for its uptime, `YYYY-MM-DD`; `null` when all recorded days count. */
  startDate: string | null;
  /** When it was made. */
  createdAtMs: number;
  /** When its own fields were last changed. */
  updatedAtMs: number;
  /** What the page shows: the worst of its own status and what open events claim. */
  shownStatus: ComponentStatus;
  /**
   * The status set by hand. The CLI needs it to work out `shownStatus` again when it ends an event without the admin
   * (design part 1 §4.3 and §5.4).
   */
  ownStatus: ComponentStatus;
  /** Whether the page hides it while it works. */
  isShownOnlyWhenDegraded: boolean;
  /** Its last 90 days; `null` when the team does not show its uptime, and then nothing says what they were. */
  uptime: ISiteUptime | null;
}
