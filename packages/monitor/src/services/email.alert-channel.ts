import { DeliveryFailureCause } from '../enums/delivery-failure-cause.enum.js';
import { envReferencePattern } from '../constants/monitor-literal.constant.js';
import { slackLinkSeparator } from '../constants/slack-message.constant.js';
import { AlertChannelKind } from '../enums/alert-channel-kind.enum.js';
import { AlertEventKind } from '../enums/alert-event-kind.enum.js';
import type { IAlertEvent } from '../interfaces/i-alert-event.js';
import type { IAlertScope } from '../interfaces/i-alert-scope.js';
import type { IDeliveryOutcome } from '../interfaces/i-delivery-outcome.js';
import type { IMailMessage } from '../interfaces/i-mail-message.js';
import type { IMailSendOutcome } from '../interfaces/i-mail-send-outcome.js';
import type { IMonitorEmailChannelConfig } from '../interfaces/i-monitor-email-channel-config.js';
import type { IRedactionSet } from '../interfaces/i-redaction-set.js';
import type { ISlackRoute } from '../interfaces/i-slack-route.js';
import type { ISlackWebhookBody } from '../interfaces/i-slack-webhook-body.js';
import type { IAlertChannel } from '../ports/alert-channel.port.js';
import type { IMailTransport } from '../ports/mail-transport.port.js';
import { SecretRedactionService } from './secret-redaction.service.js';
import { SlackMessageService } from './slack-message.service.js';

/** The longest subject line, in characters (appendix §D.2). */
const maxSubjectLength = 200;

/** The line that opens and closes a code block. */
const codeFence = '```';

/** `*bold*` as the card writes it: after a space, a bracket or the line's start, and before a space or punctuation. */
const boldPattern = /(^|[\s(])\*([^*\n]+)\*(?=[\s).,:;]|$)/g;

/** A Slack `<url|label>` link. */
const slackLinkPattern = /<([^|>]*)\|([^>]*)>/g;

/** A Slack link with the separator before it, so the top line keeps its text and loses only the links. */
const slackLinkWithSeparatorPattern = new RegExp(
  `(?:${slackLinkSeparator})?${slackLinkPattern.source}`,
  'g',
);

/**
 * The email alert channel (F48, M17 appendix §D.2, design §5.5): the Slack card's content as one plain-text message
 * to the channel's recipients, sent through an `IMailTransport` over the SMTP relay the user configured.
 *
 * @remarks
 * One message per run at most, the `run` event, about the routed checks that call for one: the same checks the Slack
 * card would show. The subject is the card's top line without its links; the body is that line with its links, then
 * each card's title, fields and failure detail, in plain text, so the runner and the report location are in it. There
 * is no HTML part. The SMTP URL is resolved by the transport from the environment at send time and joins the
 * redaction set of the message and the reason, so neither holds it.
 */
export class EmailAlertChannel implements IAlertChannel {
  readonly kind = AlertChannelKind.email;

  private readonly mailTransport: IMailTransport;

  readonly destination: string;

  /**
   * @param config - the channel's `email` config: the SMTP URL's `{{env.NAME}}` reference, the sender and the recipients.
   * @param createMailTransport - builds the transport over the variable the reference names.
   * @param slackMessages - renders the card the message is made from.
   * @param redaction - redacts the message and a failure's reason.
   */
  constructor(
    private readonly config: IMonitorEmailChannelConfig,
    createMailTransport: (smtpUrlEnvName: string) => IMailTransport,
    private readonly slackMessages: SlackMessageService = new SlackMessageService(),
    private readonly redaction: SecretRedactionService = new SecretRedactionService(),
  ) {
    this.destination = config.smtp;
    this.mailTransport = createMailTransport(this.resolveEnvName());
  }

  /**
   * One `run` event when a routed check calls for a message (its `notify`, a failure, a recovery or missed runs).
   *
   * @param scope - the run and the checks routed to the channel.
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
   * Renders the message and makes one send of it.
   *
   * @param event - the `run` event.
   * @returns delivered when the relay accepted it; a `4xx` reply or no reply (a network error) is retryable; a `5xx`
   *   reply is failed, with the reply code in the reason; an unset SMTP URL is not attempted. Never rejects.
   */
  async deliver(event: IAlertEvent): Promise<IDeliveryOutcome> {
    const { scope } = event;
    const name = this.resolveEnvName();
    const smtpUrl = scope.environment[name] ?? '';
    const [card] = this.slackMessages.render(
      scope.report,
      scope.transitions,
      [this.toRoute(scope)],
      scope.links,
    );
    if (card === undefined || smtpUrl === '') {
      return this.toOutcome({
        isAttempted: false,
        isDelivered: false,
        reason: card === undefined ? 'nothing to report' : this.describeUnsetUrl(name),
        ...(card !== undefined && name !== ''
          ? { failureCause: DeliveryFailureCause.secretMissing }
          : {}),
      });
    }
    const secrets = [{ name, value: smtpUrl }, ...scope.links.redactionSet.secrets];
    const set: IRedactionSet = { secrets: secrets.sort((a, b) => b.value.length - a.value.length) };
    const sent = await this.mailTransport.send(this.toMailMessage(card.body, set));
    return sent.isDelivered
      ? this.toOutcome({ isAttempted: true, isDelivered: true, reason: null })
      : this.toFailure(sent, set);
  }

  /** Why an unset SMTP URL stopped the send. */
  private describeUnsetUrl(name: string): string {
    const cause =
      name === '' ? 'is not an {{env.NAME}} reference' : `names ${name}, which is not set or empty`;
    return `SMTP URL ${cause}`;
  }

  /** A refused send: retryable unless the transport says it is permanent (a `5xx`, an unusable URL). */
  private toFailure(sent: IMailSendOutcome, set: IRedactionSet): IDeliveryOutcome {
    const reason = this.redaction.redact(sent.reason ?? 'not delivered', set);
    return {
      ...this.toOutcome({
        isAttempted: true,
        isDelivered: false,
        reason: sent.replyCode === null ? reason : `SMTP ${sent.replyCode}: ${reason}`,
      }),
      isRetryable: !sent.isPermanent,
    };
  }

  /** The variable the destination names; empty when it is not an `{{env.NAME}}` reference. */
  private resolveEnvName(): string {
    return envReferencePattern.exec(this.destination)?.[1] ?? '';
  }

  /** The scope's checks as the route the card is rendered for. */
  private toRoute(scope: IAlertScope): ISlackRoute {
    return {
      webhookReference: this.destination,
      checkNames: scope.checkNames,
      notifyModes: scope.notifyModes,
    };
  }

  /** The outcome of a send that was not retried or accepted by the relay; `reason` is already free of secrets. */
  private toOutcome(
    outcome: Pick<IDeliveryOutcome, 'isAttempted' | 'isDelivered' | 'reason' | 'failureCause'>,
  ): IDeliveryOutcome {
    return { ...outcome, isRetryable: false, retryAfterMs: null, httpStatus: null };
  }

  /** The card as one plain-text email, redacted as a whole, last of all. */
  private toMailMessage(body: ISlackWebhookBody, set: IRedactionSet): IMailMessage {
    const [topLine = ''] = body.text.split('\n');
    const subjectLine = topLine.replaceAll(slackLinkWithSeparatorPattern, '').trim();
    const sections = body.attachments.map((attachment) =>
      [
        attachment.title,
        ...(attachment.fields ?? []).map((field) => `${field.title}: ${field.value}`),
        attachment.text,
      ]
        .filter((line): line is string => line !== undefined)
        .join('\n'),
    );
    const text = [body.text, ...sections].map((part) => this.toPlainText(part)).join('\n\n');
    const subject = Array.from(this.toPlainText(subjectLine)).slice(0, maxSubjectLength).join('');
    return {
      from: this.config.from,
      to: this.config.to,
      subject: this.redaction.redact(subject, set),
      text: this.redaction.redact(text, set),
    };
  }

  /**
   * Turns Slack mrkdwn into plain text: links become `label (url)`, emphasis and inline code marks are dropped outside
   * code blocks, the fences go and the block's text is kept as it is, and the three escaped characters are restored.
   */
  private toPlainText(mrkdwn: string): string {
    let isInFence = false;
    const lines: string[] = [];
    for (const line of mrkdwn.split('\n')) {
      if (line.startsWith(codeFence)) {
        isInFence = !isInFence;
      } else {
        lines.push(isInFence ? line : this.stripMarks(line));
      }
    }
    return lines
      .join('\n')
      .replaceAll('&lt;', '<')
      .replaceAll('&gt;', '>')
      .replaceAll('&amp;', '&');
  }

  /** One line outside a code block: links as `label (url)`, `*bold*` at word edges and backticks removed. */
  private stripMarks(line: string): string {
    return line
      .replace(slackLinkPattern, '$2 ($1)')
      .replaceAll(boldPattern, '$1$2')
      .replaceAll('`', '');
  }
}
