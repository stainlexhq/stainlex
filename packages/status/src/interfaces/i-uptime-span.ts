import type { ComponentStatus } from '../enums/component-status.enum.js';

/**
 * A stretch of time in which a component showed one status: what uptime reads of a `componentStatusSpan` row (F50,
 * appendix §A).
 */
export interface IUptimeSpan {
  /** The status shown. */
  readonly status: ComponentStatus;
  /** When it began, in milliseconds since 1970. */
  readonly startedAt: number;
  /** When it ended, in milliseconds since 1970; `null` while it lasts. */
  readonly endedAt: number | null;
}
