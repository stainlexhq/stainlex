import {
  slackPostTimeoutMs,
  slackTooManyRequestsStatus,
} from '../constants/slack-delivery.constant.js';
import type { IMonitorHttpExchange } from '../interfaces/i-monitor-http-exchange.js';
import type { ISlackDelivery } from '../interfaces/i-slack-delivery.js';
import type { ISlackDeliveryOutcome } from '../interfaces/i-slack-delivery-outcome.js';
import type { IHttpRequester } from '../ports/http-requester.port.js';
import type { ISlackNotifier } from '../ports/slack-notifier.port.js';

/**
 * The production adapter of the `ISlackNotifier` port: one JSON POST over the effective `IHttpRequester` (F48,
 * design §6, appendix D.1).
 *
 * @remarks
 * It makes one POST per call and reports what came of it; spacing and the `429` retries are `NotificationService`'s.
 * The webhook URL is never in the outcome: a failure's reason is the requester's one redacted line or the status.
 */
export class WebhookSlackNotifier implements ISlackNotifier {
  /**
   * @param httpRequester - sends the POST.
   */
  constructor(private readonly httpRequester: IHttpRequester) {}

  /**
   * Makes one POST of the message body.
   *
   * @param delivery - the webhook URL and the body.
   * @param signal - aborts the POST.
   * @returns delivered for a `2xx`; otherwise the status, a `429`'s `Retry-After` in milliseconds (`null` when it
   *   sent none or not a whole number of seconds) and why, with `status` `null` when no response arrived.
   */
  async post(delivery: ISlackDelivery, signal: AbortSignal): Promise<ISlackDeliveryOutcome> {
    const exchange = await this.httpRequester.send(
      {
        method: 'POST',
        url: delivery.webhookUrl,
        headers: { 'content-type': 'application/json' },
        body: new TextEncoder().encode(JSON.stringify(delivery.body)),
        timeoutMs: slackPostTimeoutMs,
        allowedHosts: [],
      },
      signal,
    );
    if (exchange.failure !== null) {
      return {
        isDelivered: false,
        status: null,
        retryAfterMs: null,
        reason: exchange.failure.reason,
      };
    }
    const isDelivered = exchange.status >= 200 && exchange.status < 300;
    return {
      isDelivered,
      status: exchange.status,
      retryAfterMs:
        exchange.status === slackTooManyRequestsStatus ? readRetryAfterMs(exchange) : null,
      reason: isDelivered ? null : `Slack answered HTTP ${exchange.status}`,
    };
  }
}

/**
 * Reads a `Retry-After` given as whole seconds; an HTTP date or a malformed value reads as none.
 *
 * @param exchange - the `429` response.
 * @returns the wait in milliseconds, or `null`.
 */
export function readRetryAfterMs(exchange: IMonitorHttpExchange): number | null {
  const header = Object.entries(exchange.headers).find(
    ([name]) => name.toLowerCase() === 'retry-after',
  );
  const value = header?.[1].trim() ?? '';
  return /^\d+$/.test(value) ? Number(value) * 1000 : null;
}
