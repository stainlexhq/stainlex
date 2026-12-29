import type { ComponentStatus } from '../enums/component-status.enum.js';

/** Days next to each other that look the same in the uptime bars (F50 look §7). */
export interface ISiteUptimeRun {
  /** The oldest of them, `YYYY-MM-DD`. */
  firstDay: string;
  /** How many there are, at least one. */
  dayCount: number;
  /** The worst status each of them had; `null` when there is no information. */
  status: ComponentStatus | null;
}
