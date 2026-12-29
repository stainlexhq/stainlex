import type { ComponentStatus } from '../enums/component-status.enum.js';

/** A time in which a component showed one status (F50, design part 1 §4.3). */
export interface ISiteStatusSpan {
  /** The status it showed. */
  status: ComponentStatus;
  /** When it began, which may be before the 90 days. */
  startedAtMs: number;
  /** When it ended; `null` while it lasts. */
  endedAtMs: number | null;
}
