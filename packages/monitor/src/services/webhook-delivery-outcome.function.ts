import {
  webhookAcceptedStatusCeiling,
  webhookAcceptedStatusFloor,
  webhookServerErrorStatus,
  webhookTooManyRequestsStatus,
} from '../constants/webhook-alert.constant.js';
import type { IDeliveryOutcome } from '../interfaces/i-delivery-outcome.js';
import type { IMonitorHttpExchange } from '../interfaces/i-monitor-http-exchange.js';
import { readRetryAfterMs } from './webhook.slack-notifier.js';

/**
 * Whether a status is one the receiver may answer differently next time: `429` and every `5xx`.
 *
 * @param status - the HTTP status.
 * @returns `true` when the delivery is worth another attempt.
 */
function isRetryableStatus(status: number): boolean {
  return status === webhookTooManyRequestsStatus || status >= webhookServerErrorStatus;
}

/**
 * Classifies a receiver's answer to one signed delivery (M17 design §5.7, as PagerDuty's PD-OVR): `2xx` is
 * delivered; `429`, any `5xx` and a network error (no response) are retryable; every other status is refused for
 * good, as the same body would be refused again.
 *
 * @param exchange - the POST's exchange.
 * @returns the outcome, with the reason as the requester or the status gives it: the caller redacts it.
 */
export function toWebhookOutcome(exchange: IMonitorHttpExchange): IDeliveryOutcome {
  if (exchange.failure !== null) {
    return {
      isDelivered: false,
      isAttempted: true,
      isRetryable: true,
      retryAfterMs: null,
      httpStatus: null,
      reason: exchange.failure.reason,
    };
  }
  const { status } = exchange;
  const isDelivered = status >= webhookAcceptedStatusFloor && status < webhookAcceptedStatusCeiling;
  return {
    isDelivered,
    isAttempted: true,
    isRetryable: !isDelivered && isRetryableStatus(status),
    retryAfterMs: status === webhookTooManyRequestsStatus ? readRetryAfterMs(exchange) : null,
    httpStatus: status,
    reason: isDelivered ? null : `The webhook answered HTTP ${status}`,
  };
}
