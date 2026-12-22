import { DeliveryFailureCause } from '../enums/delivery-failure-cause.enum.js';
import type { IClock } from '@stainlex/writer-kit';

import { envReferencePattern } from '../constants/monitor-literal.constant.js';
import {
  webhookNothingToReportReason,
  webhookPostTimeoutMs,
  webhookRunCheckKey,
} from '../constants/webhook-alert.constant.js';
import { AlertChannelKind } from '../enums/alert-channel-kind.enum.js';
import { AlertEventKind } from '../enums/alert-event-kind.enum.js';
import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import { MonitorNotifyMode } from '../enums/monitor-notify-mode.enum.js';
import type { IAlertEvent } from '../interfaces/i-alert-event.js';
import type { IMonitorCheckResult } from '../interfaces/i-monitor-check-result.js';
import type { IAlertScope } from '../interfaces/i-alert-scope.js';
import type { IDeliveryOutcome } from '../interfaces/i-delivery-outcome.js';
import type { IWebhookCredentials } from '../interfaces/i-webhook-credentials.js';
import type { IMonitorWebhookChannelConfig } from '../interfaces/i-monitor-webhook-channel-config.js';
import type { IAlertChannel } from '../ports/alert-channel.port.js';
import type { IHttpRequester } from '../ports/http-requester.port.js';
import { SecretRedactionService } from './secret-redaction.service.js';
import {
  buildWebhookHeaders,
  deriveWebhookId,
  isWebhookSecret,
} from './standard-webhook-signature.function.js';
import { WebhookEventBodyService } from './webhook-event-body.service.js';
import { toWebhookOutcome } from './webhook-delivery-outcome.function.js';

/** Encodes each body once, for the POST and the signature alike. */
const encoder = new TextEncoder();

/**
 * The signed webhook alert channel (F48, M17 appendix §D.3, design §5.7): one Standard Webhooks v1 POST per event to
 * the URL the user configured, signed with the user's secret through Web Crypto, so it runs in every runner bundle.
 *
 * @remarks
 * Events: one `check.failed`, `check.recovered` or `check.missedRuns` per check that changed, and `run.completed`
 * when a routed check has `notify: every-run`. The `webhook-id` is a hash of the run, this channel's name and the
 * event, so every retry of one message carries the same id; for `run.completed`, which has no check, the hashed
 * `check` is the fixed `run.completed`, and a check event's is `<type>:<check name>`, so no two events of a run
 * share an id. The URL and the secret resolve from the environment at delivery; a reason holds neither.
 */
export class WebhookAlertChannel implements IAlertChannel {
  readonly kind = AlertChannelKind.webhook;

  readonly destination: string;

  private readonly bodies = new WebhookEventBodyService();

  private readonly redaction = new SecretRedactionService();

  /**
   * @param name - the channel's name in `config.yml`; the `webhook-id` hashes it.
   * @param config - the URL and the signing secret, each an `{{env.NAME}}` reference.
   * @param httpRequester - makes the POST.
   * @param clock - the only source of the signing time.
   */
  constructor(
    private readonly name: string,
    private readonly config: IMonitorWebhookChannelConfig,
    private readonly httpRequester: IHttpRequester,
    private readonly clock: IClock,
  ) {
    this.destination = config.url;
  }

  /**
   * Plans one event per check change, then `run.completed` under every-run.
   *
   * @param scope - the run and the checks routed to the channel.
   * @returns the events: per check, by name, `failed` on the change to failing (the first failing run; a repeat
   *   failing run sends none, like PagerDuty's trigger), `recovered` and `missedRuns`; then the `run` event.
   */
  planEvents(scope: IAlertScope): IAlertEvent[] {
    const events = scope.checkNames.flatMap((name) =>
      this.planCheckKinds(scope, name).map((kind) => ({ kind, checks: [name], scope })),
    );
    const isEveryRun = scope.notifyModes.includes(MonitorNotifyMode.everyRun);
    return isEveryRun
      ? [...events, { kind: AlertEventKind.run, checks: scope.checkNames, scope }]
      : events;
  }

  /** The kinds of event one check calls for, in send order. */
  private planCheckKinds(scope: IAlertScope, name: string): AlertEventKind[] {
    const check = scope.report.checks.find((candidate) => candidate.name === name);
    const transition = scope.transitions.find(({ checkName }) => checkName === name);
    return [
      ...(this.isNewlyFailing(scope, check) ? [AlertEventKind.failed] : []),
      ...(transition?.isRecovered === true ? [AlertEventKind.recovered] : []),
      ...((transition?.missedRuns ?? 0) > 0 ? [AlertEventKind.missedRuns] : []),
    ];
  }

  /** Whether the check fails now after a run that did not: no state entry, or none failing in it. */
  private isNewlyFailing(scope: IAlertScope, check: IMonitorCheckResult | undefined): boolean {
    if (check === undefined || check.status === MonitorCheckStatus.passed) {
      return false;
    }
    const previous = scope.previous.checks.find((entry) => entry.name === check.name);
    return (previous?.consecutiveFailures ?? 0) === 0;
  }

  /**
   * Builds, signs and makes one POST of an event.
   *
   * @param event - one of `planEvents`' events.
   * @param signal - aborts the POST.
   * @returns delivered for a `2xx`; a `429`, a `5xx` or a network error is retryable; any other status is refused. An
   *   unset or malformed URL or secret is not attempted, and its reason names the variable, never the value.
   */
  async deliver(event: IAlertEvent, signal: AbortSignal): Promise<IDeliveryOutcome> {
    const credentials = this.resolveCredentials(event.scope);
    const unusableReason = this.describeUnusableCredentials(credentials);
    if (unusableReason !== null) {
      return this.toNotAttempted(
        unusableReason,
        this.hasUnsetSecret(credentials) ? DeliveryFailureCause.secretMissing : undefined,
      );
    }
    const webhookId = await deriveWebhookId(
      event.scope.report.runId ?? event.scope.report.startedAt,
      this.name,
      event.kind === AlertEventKind.run
        ? webhookRunCheckKey
        : `${event.kind}:${event.checks.join(',')}`,
    );
    const eventBody = this.bodies.build(event, webhookId);
    if (eventBody === null) {
      return this.toNotAttempted(webhookNothingToReportReason);
    }
    const body = JSON.stringify(eventBody);
    const headers = await buildWebhookHeaders(credentials.secret, webhookId, body, this.clock);
    const exchange = await this.httpRequester.send(
      {
        method: 'POST',
        url: credentials.url,
        headers: { ...headers },
        body: encoder.encode(body),
        timeoutMs: webhookPostTimeoutMs,
        allowedHosts: [],
      },
      signal,
    );
    const outcome = toWebhookOutcome(exchange);
    const secrets = [
      { name: credentials.urlName, value: credentials.url },
      { name: credentials.secretName, value: credentials.secret },
      ...event.scope.links.redactionSet.secrets,
    ].sort((a, b) => b.value.length - a.value.length);
    return {
      ...outcome,
      reason: outcome.reason === null ? null : this.redaction.redact(outcome.reason, { secrets }),
    };
  }

  /** Reads the channel's URL and secret from the scope's environment. */
  private resolveCredentials(scope: IAlertScope): IWebhookCredentials {
    const urlName = envReferencePattern.exec(this.config.url)?.[1] ?? '';
    const secretName = envReferencePattern.exec(this.config.secret)?.[1] ?? '';
    return {
      urlName,
      url: scope.environment[urlName] ?? '',
      secretName,
      secret: scope.environment[secretName] ?? '',
    };
  }

  /** Whether both variables are named and one of them is not set. */
  private hasUnsetSecret(credentials: IWebhookCredentials): boolean {
    return (
      credentials.urlName !== '' &&
      credentials.secretName !== '' &&
      (credentials.url === '' || credentials.secret === '')
    );
  }

  /** Why the credentials cannot be used, naming the variable or config field and never a value; `null` when they can. */
  private describeUnusableCredentials(credentials: IWebhookCredentials): string | null {
    if (credentials.urlName === '') {
      return 'webhook url is not an {{env.NAME}} reference';
    }
    if (credentials.secretName === '') {
      return 'webhook secret is not an {{env.NAME}} reference';
    }
    if (credentials.url === '') {
      return `webhook url names ${credentials.urlName}, which is not set`;
    }
    if (credentials.secret === '') {
      return `webhook secret names ${credentials.secretName}, which is not set`;
    }
    return isWebhookSecret(credentials.secret)
      ? null
      : `webhook secret ${credentials.secretName} is not whsec_ followed by base64`;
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
}
