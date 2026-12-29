import type { ComponentStatus } from '../enums/component-status.enum.js';

/** The state a day's bar shows. Maintenance is not among them: alone it is no trouble. */
export type UptimeDayState = Exclude<ComponentStatus, ComponentStatus.underMaintenance>;

/**
 * One component's day: what its bar shows and what it adds to the uptime (F50, design part 2 §8.4).
 */
export interface IUptimeDay {
  /** The day in the page's zone, as `YYYY-MM-DD`. */
  readonly date: string;
  /** The worst state the component had on it; `null` when there is no information, which is drawn grey. */
  readonly state: UptimeDayState | null;
  /** The length of the day, up to now for today; `0` when there is no information, so that it counts for nothing. */
  readonly countedMs: number;
  /** How long a major outage lasted. */
  readonly majorMs: number;
  /** How long a partial outage lasted. */
  readonly partialMs: number;
}
