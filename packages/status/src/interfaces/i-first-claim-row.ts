import type { ComponentStatus } from '../enums/component-status.enum.js';

/** The first status set by hand for a component, and whether a new start date would hide downtime (F50, part 2 §8.4). */
export interface IFirstClaimRow {
  /** The status. */
  readonly status: ComponentStatus;
  /** Since when, in milliseconds since 1970: there is a record of the component on every day from then on. */
  readonly startedAt: number;
  /** 1 when there is downtime on record before the date, else 0. */
  readonly hasDowntimeBefore: number;
}
