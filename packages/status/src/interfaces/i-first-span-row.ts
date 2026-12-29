import type { ComponentStatus } from '../enums/component-status.enum.js';

/** A component's first span, and whether a new start date would hide downtime (F50, design part 2 §8.4). */
export interface IFirstSpanRow {
  /** The span's id. */
  readonly id: string;
  /** What the component showed first. */
  readonly status: ComponentStatus;
  /** Since when, in milliseconds since 1970. */
  readonly startedAt: number;
  /** 1 when there is downtime on record before the date, else 0. */
  readonly hasDowntimeBefore: number;
}
