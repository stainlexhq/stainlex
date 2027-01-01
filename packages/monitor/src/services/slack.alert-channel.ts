import { DeliveryFailureCause } from '../enums/delivery-failure-cause.enum.js';
import { envReferencePattern } from '../constants/monitor-literal.constant.js';
import { slackTooManyRequestsStatus } from '../constants/slack-delivery.constant.js';
import { AlertChannelKind } from '../enums/alert-channel-kind.enum.js';
import { AlertEventKind } from '../enums/alert-event-kind.enum.js';
import type { IAlertEvent } from '../interfaces/i-alert-event.js';
import type { IAlertScope } from '../interfaces/i-alert-scope.js';
import type { IDeliveryOutcome } from '../interfaces/i-delivery-outcome.js';
import type { IRedactionSet } from '../interfaces/i-redaction-set.js';
import type { ISlackDeliveryOutcome } from '../interfaces/i-slack-delivery-outcome.js';
import type { ISlackRoute } from '../interfaces/i-slack-route.js';
import type { IAlertChannel } from '../ports/alert-channel.port.js';
import type { ISlackNotifier } from '../ports/slack-notifier.port.js';
import { SecretRedactionService } from './secret-redaction.service.js';
import { SlackMessageService } from './slack-message.service.js';

/**
 * The Slack alert channel (F48, M17 appendix §A.1, design §5.4): today's card from `SlackMessageService`, posted by
 * `ISlackNotifier` to one incoming webhook, unchanged.
 *
 * @remarks
 * One message per run at most, the `run` event, about the routed checks that call for one. The webhook URL is
 * resolved from the environment at delivery and joins the redaction set of the reason, so no outcome holds it.
 */
export class SlackAlertChannel implements IAlertChannel {
  readonly kind = AlertChannelKind.slack;

  /**
   * @param destination - the webhook's `{{env.NAME}}` reference.
   * @param slackNotifier - makes one POST.
   * @param slackMessages - renders the card.
   * @param redaction - redacts a failure's reason.
   */
  constructor(
    readonly destination: string,
    private readonly slackNotifier: ISlackNotifier,
    private readonly slackMessages: SlackMessageService = new SlackMessageService(),
    private readonly redaction: SecretRedactionService = new SecretRedactionService(),
  ) {}

  /**
   * One `run` event when a routed check calls for a message (its `notify`, a failure, a recovery or missed runs).
   *
   * @param scope - the run and the checks routed to the webhook.
   * @returns the event, about the contributing checks sorted by name; none when no check calls for a message.
   */
  planEvents(scope: IAlertScope): IAlertEvent[] {
    const contributing = this.slackMessages.pickContributing(
      scope.report,
      this.toRoute(scope),
      new Map(scope.transitions.map((transition) => [transition.checkName, transition])),
    );
    if (contributing.length === 0) {
      return [];
    }
    const checks = contributing
      .map(({ name }) => name)
      .sort((left, right) => (left < right ? -1 : Number(left > right)));
    return [{ kind: AlertEventKind.run, checks, scope }];
  }

  /**
   * Renders the card and makes one POST of it.
   *
   * @param event - the `run` event.
   * @param signal - aborts the POST.
   * @returns delivered for a `2xx`; a `429` is retryable, with its `Retry-After`; an unset webhook is not attempted.
   */
  async deliver(event: IAlertEvent, signal: AbortSignal): Promise<IDeliveryOutcome> {
    const { scope } = event;
    const name = envReferencePattern.exec(this.destination)?.[1] ?? '';
    const webhookUrl = scope.environment[name] ?? '';
    const [message] = this.slackMessages.render(
      scope.report,
      scope.transitions,
      [this.toRoute(scope)],
      scope.links,
    );
    if (message === undefined) {
      return this.toNotAttempted('nothing to report');
    }
    if (webhookUrl === '') {
      return name === ''
        ? this.toNotAttempted('webhook is not an {{env.NAME}} reference')
        : this.toNotAttempted(
            `webhook names ${name}, which is not set or empty`,
            DeliveryFailureCause.secretMissing,
          );
    }
    const outcome = await this.slackNotifier.post({ webhookUrl, body: message.body }, signal);
    const secrets = [{ name, value: webhookUrl }, ...scope.links.redactionSet.secrets];
    return this.toOutcome(outcome, {
      secrets: secrets.sort((a, b) => b.value.length - a.value.length),
    });
  }

  /** The scope's checks as today's route of this webhook. */
  private toRoute(scope: IAlertScope): ISlackRoute {
    return {
      webhookReference: this.destination,
      checkNames: scope.checkNames,
      notifyModes: scope.notifyModes,
    };
  }

  /** An outcome for a message that was never posted. */
  private toNotAttempted(reason: string, failureCause?: DeliveryFailureCause): IDeliveryOutcome {
    return {
      isDelivered: false,
      isAttempted: false,
      isRetryable: false,
      retryAfterMs: null,
      httpStatus: null,
      reason,
      ...(failureCause === undefined ? {} : { failureCause }),
    };
  }

  /** The POST's outcome, its reason redacted against the set that holds the webhook URL. */
  private toOutcome(outcome: ISlackDeliveryOutcome, set: IRedactionSet): IDeliveryOutcome {
    return {
      isDelivered: outcome.isDelivered,
      isAttempted: true,
      isRetryable: outcome.status === slackTooManyRequestsStatus,
      retryAfterMs: outcome.retryAfterMs,
      httpStatus: outcome.status,
      reason: outcome.isDelivered
        ? null
        : this.redaction.redact(outcome.reason ?? 'not delivered', set),
    };
  }
}
