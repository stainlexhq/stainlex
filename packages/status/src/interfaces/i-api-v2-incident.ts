import type { IApiV2Event } from './i-api-v2-event.js';

/** An incident in the `/api/v2` files, with Statuspage's keys (F50, raw 15 §9.2). */
export interface IApiV2Incident extends IApiV2Event {
  /** When the team is reminded of it, which is not public here. */
  reminder_intervals: null;
}
