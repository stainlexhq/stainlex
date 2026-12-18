import {
  slackDefaultRetryAfterMs,
  slackMaxRetries,
  slackMaxRetryAfterMs,
  slackPostSpacingMs,
  slackTooManyRequestsStatus,
} from '../constants/slack-delivery.constant.js';
import { envReferencePattern } from '../constants/monitor-literal.constant.js';
import { MonitorNotificationStatus } from '../enums/monitor-notification-status.enum.js';
import type { IMonitorNotificationResult } from '../interfaces/i-monitor-notification-result.js';
import type { IRedactionSet } from '../interfaces/i-redaction-set.js';
import type { ISlackDelivery } from '../interfaces/i-slack-delivery.js';
import type { ISlackDeliveryOutcome } from '../interfaces/i-slack-delivery-outcome.js';
import type { ISlackMessage } from '../interfaces/i-slack-message.js';
import type { ISlackNotifier } from '../ports/slack-notifier.port.js';
import type { ITimer } from '../ports/timer.port.js';
import type { SecretRedactionService } from './secret-redaction.service.js';

/**
 * Delivers a run's Slack messages (F48, design §6): resolves each webhook, spaces the posts to one webhook, retries a
 * `429` and turns every failure into a result.
 *
 * @remarks
 * The webhook URL comes from the environment at delivery and joins the redaction set, so no result holds it.
 */
export class NotificationService {
  /**
   * @param slackNotifier - makes one POST.
   * @param timer - the only way to wait.
   * @param secretRedactionService - redacts each failure's reason.
   */
  constructor(
    private readonly slackNotifier: ISlackNotifier,
    private readonly timer: ITimer,
    private readonly secretRedactionService: SecretRedactionService,
  ) {}

  /**
   * Posts each message to its webhook, one after another.
   *
   * @param messages - the run's messages, one per webhook.
   * @param environment - the environment core passes in, where each webhook URL lives.
   * @param redaction - the secrets to remove from a reason; the webhook URLs are added to it.
   * @param signal - stops the waits and the posts.
   * @returns one result per message, in order; a failure is a `failed` result with its reason, never a throw.
   */
  async deliver(
    messages: readonly ISlackMessage[],
    environment: Readonly<Record<string, string>>,
    redaction: IRedactionSet,
    signal: AbortSignal,
  ): Promise<IMonitorNotificationResult[]> {
    const results: IMonitorNotificationResult[] = [];
    const postedWebhooks = new Set<string>();
    for (const message of messages) {
      if (postedWebhooks.has(message.webhookReference)) {
        await this.timer.wait(slackPostSpacingMs, signal);
      }
      postedWebhooks.add(message.webhookReference);
      results.push(await this.deliverOne(message, environment, redaction, signal));
    }
    return results;
  }

  /** Delivers one message: resolves its URL, posts, and retries a `429` at most `slackMaxRetries` times. */
  private async deliverOne(
    message: ISlackMessage,
    environment: Readonly<Record<string, string>>,
    redaction: IRedactionSet,
    signal: AbortSignal,
  ): Promise<IMonitorNotificationResult> {
    const webhook = message.webhookReference;
    const name = envReferencePattern.exec(webhook)?.[1] ?? '';
    const webhookUrl = environment[name] ?? '';
    if (webhookUrl === '') {
      const cause =
        name === '' ? 'is not an {{env.NAME}} reference' : `names ${name}, which is not set`;
      return { webhook, status: MonitorNotificationStatus.failed, reason: `webhook ${cause}` };
    }
    const outcome = await this.postWithRetries({ webhookUrl, body: message.body }, signal);
    const secrets = [{ name, value: webhookUrl }, ...redaction.secrets];
    return this.toResult(webhook, outcome, {
      secrets: secrets.sort((a, b) => b.value.length - a.value.length),
    });
  }

  /**
   * Posts, then retries a `429` after its `Retry-After` (else 30 s) at most `slackMaxRetries` times; a `Retry-After`
   * over `slackMaxRetryAfterMs` is not waited for: that `429` is the outcome, with the reason saying so.
   */
  private async postWithRetries(
    delivery: ISlackDelivery,
    signal: AbortSignal,
  ): Promise<ISlackDeliveryOutcome> {
    let outcome = await this.slackNotifier.post(delivery, signal);
    for (
      let retry = 0;
      retry < slackMaxRetries && outcome.status === slackTooManyRequestsStatus;
      retry += 1
    ) {
      const waitMs = outcome.retryAfterMs ?? slackDefaultRetryAfterMs;
      if (waitMs > slackMaxRetryAfterMs) {
        return {
          ...outcome,
          reason: `Slack asked to retry after ${waitMs / 1000} s, over the ${slackMaxRetryAfterMs / 1000} s limit`,
        };
      }
      await this.timer.wait(waitMs, signal);
      outcome = await this.slackNotifier.post(delivery, signal);
    }
    return outcome;
  }

  /** The result of the last outcome, its reason redacted against the set that holds the webhook URL. */
  private toResult(
    webhook: string,
    outcome: ISlackDeliveryOutcome,
    set: IRedactionSet,
  ): IMonitorNotificationResult {
    if (outcome.isDelivered) {
      return { webhook, status: MonitorNotificationStatus.sent, reason: null };
    }
    return {
      webhook,
      status: MonitorNotificationStatus.failed,
      reason: this.secretRedactionService.redact(outcome.reason ?? 'not delivered', set),
    };
  }
}
