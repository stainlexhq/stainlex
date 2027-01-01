import type { ComponentStatus } from '../enums/component-status.enum.js';

/** What a person can set on a component (F50, SP-8, SP-9, SP-11, SP-14, SP-24). */
export interface IComponentFields {
  /** Its name on the page. */
  name: string;
  /** What it is, in a sentence, if somebody wrote one. */
  description: string | null;
  /** The group it is in; `null` when it stands by itself. */
  groupId: string | null;
  /** The status set by hand. The page shows the worst of it and what open incidents and downtime claim. */
  ownStatus: ComponentStatus;
  /** The first day that counts for its uptime, `YYYY-MM-DD` in the page's time zone; `null` when all recorded days count. */
  startDate: string | null;
  /** Whether the page shows its uptime. */
  isUptimeShown: boolean;
  /** Whether the page hides it while it works. */
  isShownOnlyWhenDegraded: boolean;
  /** Whether its incidents are published and resolved without a person (design part 2 §6.6). */
  isAutomatic: boolean;
  /** Whether subscribers are told of those incidents (design part 2 §6.6). It means nothing while the other switch is off. */
  isAutomaticTold: boolean;
}
