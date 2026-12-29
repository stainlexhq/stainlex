import type { IApiV2Event } from './i-api-v2-event.js';

/** A planned downtime in the `/api/v2` files, with Statuspage's keys (F50, raw 15 §9.2). */
export interface IApiV2Maintenance extends IApiV2Event {
  /** Its planned start. */
  scheduled_for: string | null;
  /** Its planned end. */
  scheduled_until: string | null;
}
