import type { PagerDutyEventAction } from '../enums/pagerduty-event-action.enum.js';
import type { IPagerDutyEventPayload } from './i-pagerduty-event-payload.js';

/**
 * The body of one Events API v2 request (F48, M17 appendix §D.1; PD-SEND, PD-REF). Field names are PagerDuty's.
 *
 * @remarks
 * `routing_key` is the resolved secret: the channel posts it and never logs, reports or stores the body.
 */
export interface IPagerDutyEvent {
  /** The integration's routing key, resolved from the channel's `{{env.NAME}}`. */
  routing_key: string;
  /** Whether this opens or closes the incident. */
  event_action: PagerDutyEventAction;
  /** `<prefix>/<check>`, at most 255 characters; the same for a check's trigger and its resolve. */
  dedup_key: string;
  /** What the incident shows; sent with a trigger only. */
  payload?: IPagerDutyEventPayload;
}
