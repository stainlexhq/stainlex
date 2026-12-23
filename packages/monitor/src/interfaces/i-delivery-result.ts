import type { AlertChannelKind } from '../enums/alert-channel-kind.enum.js';
import type { AlertEventKind } from '../enums/alert-event-kind.enum.js';
import type { DeliveryFailureCause } from '../enums/delivery-failure-cause.enum.js';
import type { DeliveryStatus } from '../enums/delivery-status.enum.js';

/**
 * What happened to one alert message of a run (F48 M17, appendix §A.2): one per channel message, in the report's
 * `deliveries` and the run record's.
 *
 * @remarks
 * Defined with the run history (task 1210); the alert-channel port (task 1204) fills it.
 */
export interface IDeliveryResult {
  /** The channel's name in `monitors/config.yml`. */
  channel: string;
  /** The channel's kind. */
  kind: AlertChannelKind;
  /** What the message reports. */
  event: AlertEventKind;
  /** The names of the checks the message is about, sorted. */
  checks: string[];
  /** What happened to the message. */
  status: DeliveryStatus;
  /** How many times it was sent; `0` when it was not attempted. */
  attempts: number;
  /** The last HTTP status the channel answered; `null` when none (SMTP, or no response). */
  httpStatus: number | null;
  /** Why it failed or was not sent, redacted; `null` when it was sent. */
  reason: string | null;
  /** Why it failed, when a channel found the cause (an unset secret); absent otherwise. */
  failureCause?: DeliveryFailureCause;
  /** The location whose quorum claim sent it; `null` when this location decided alone. */
  claimedBy: string | null;
}
