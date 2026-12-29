import type { AdminIconName } from '../constants/admin-icons.constant.js';

/** How a check of the monitor stands, in the words of a screen. */
export interface ICheckStanding {
  /** Its mark. */
  mark: AdminIconName;
  /** What it says, such as `Failing since 14:12`. */
  text: string;
  /** Whether it fails, or answers too slowly, where there is news of it. */
  isFailing: boolean;
}
