import type { DeliveryFailureCause } from '../enums/delivery-failure-cause.enum.js';
import type { PagerDutyEventStatus } from '../enums/pagerduty-event-status.enum.js';

/**
 * What one attempt of one alert message came to (F48, M17 appendix §A.1, design §5.4): the channel's answer, from
 * which `NotificationService` decides whether to retry and records the delivery.
 *
 * @remarks
 * One attempt per call: retrying is the fan-out's rule, not the channel's, as for `ISlackDeliveryOutcome`.
 */
export interface IDeliveryOutcome {
  /** Whether the destination accepted the message. */
  isDelivered: boolean;
  /** Whether anything was sent; `false` when the channel stopped first, such as on an unset `{{env.NAME}}`. */
  isAttempted: boolean;
  /** Whether the channel's provider asks for the message again, such as Slack's `429`. */
  isRetryable: boolean;
  /** How long the provider asked to wait before the retry, in milliseconds; `null` when it did not say. */
  retryAfterMs: number | null;
  /** The HTTP status the destination answered; `null` when none arrived or the channel is not HTTP. */
  httpStatus: number | null;
  /** Why it was not delivered, already redacted by the channel; `null` when it was. */
  reason: string | null;
  /** Set by a channel that stopped on an unset `{{env.NAME}}` secret; absent for every other outcome. */
  failureCause?: DeliveryFailureCause;
  /**
   * How a PagerDuty event ended, for the incident the check holds on the channel (M17 design §5.6); set by the
   * PagerDuty channel when it posted, absent for every other kind and for a message never sent.
   */
  incidentStatus?: PagerDutyEventStatus;
}
