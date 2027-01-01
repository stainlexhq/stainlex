import { DeliveryFailureCause } from '../enums/delivery-failure-cause.enum.js';
import { defaultMonitorLocation } from '../constants/monitor-defaults.constant.js';
import { notSentReasons } from '../constants/monitor-run-links.constant.js';
import { envReferencePattern } from '../constants/monitor-literal.constant.js';
import { pagerDutyEventsUrl, pagerDutyPostTimeoutMs } from '../constants/pagerduty.constant.js';
import { AlertChannelKind } from '../enums/alert-channel-kind.enum.js';
import { AlertEventKind } from '../enums/alert-event-kind.enum.js';
import { MonitorStepStatus } from '../enums/monitor-step-status.enum.js';
import { PagerDutyEventAction } from '../enums/pagerduty-event-action.enum.js';
import { PagerDutyEventStatus } from '../enums/pagerduty-event-status.enum.js';
import type { IAlertEvent } from '../interfaces/i-alert-event.js';
import type { IAlertScope } from '../interfaces/i-alert-scope.js';
import type { IDeliveryOutcome } from '../interfaces/i-delivery-outcome.js';
import type { IMonitorCheckResult } from '../interfaces/i-monitor-check-result.js';
import type { IMonitorPagerDutyChannelConfig } from '../interfaces/i-monitor-pagerduty-channel-config.js';
import type { IPagerDutyEvent } from '../interfaces/i-pagerduty-event.js';
import type { IPagerDutyIncidentSource } from '../interfaces/i-pagerduty-incident-source.js';
import type { IMonitorHttpExchange } from '../interfaces/i-monitor-http-exchange.js';
import type { IRedactionSet } from '../interfaces/i-redaction-set.js';
import type { IAlertChannel } from '../ports/alert-channel.port.js';
import type { IHttpRequester } from '../ports/http-requester.port.js';
import { CheckTransitionService } from './check-transition.service.js';
import { PagerDutyEventService } from './pagerduty-event.service.js';
import { SecretRedactionService } from './secret-redaction.service.js';

/**
 * The PagerDuty alert channel (F48, M17 design §5.6, appendix §D.1): one Events API v2 incident per failing check, a
 * `trigger` when it fails with none open and a `resolve` when it passes with one open, both under one `dedup_key`.
 *
 * @remarks
 * `planEvents` reads the incidents the previous run left open (`openIncidents`) through
 * `CheckTransitionService.decideIncidentAction`; `deliver` makes one POST and classifies PagerDuty's answer, which
 * the fan-out folds back into the state. The routing key is the user's, resolved from the environment at delivery,
 * and joins the redaction set of the reason, so no outcome holds it.
 */
export class PagerDutyAlertChannel implements IAlertChannel {
  readonly kind = AlertChannelKind.pagerduty;

  readonly destination: string;

  private readonly events = new PagerDutyEventService();

  private readonly transitions = new CheckTransitionService();

  private readonly redaction = new SecretRedactionService();

  /**
   * @param name - the channel's name in `monitors/config.yml`, the one `openIncidents` lists.
   * @param config - the channel's `routingKey`, `severity` and `dedupKeyPrefix`.
   * @param httpRequester - makes the POST.
   * @param eventsUrl - where events are posted: PagerDuty's Events API v2, which only a spec changes.
   */
  constructor(
    private readonly name: string,
    private readonly config: IMonitorPagerDutyChannelConfig,
    private readonly httpRequester: IHttpRequester,
    private readonly eventsUrl: string = pagerDutyEventsUrl,
  ) {
    this.destination = config.routingKey;
  }

  /**
   * One event per routed check that calls for one: a `trigger` for a failing check with no open incident, a
   * `resolve` for a passing check with one.
   *
   * @param scope - the run, the checks routed here and the state the previous run left.
   * @returns the events in check-name order; none when no check changed.
   */
  planEvents(scope: IAlertScope): IAlertEvent[] {
    return scope.checkNames.flatMap((checkName): IAlertEvent[] => {
      const result = scope.report.checks.find(({ name }) => name === checkName);
      if (result === undefined) {
        return [];
      }
      const previous = scope.previous.checks.find(({ name }) => name === checkName);
      const action = this.transitions.decideIncidentAction(result, previous, this.name);
      if (action === null) {
        return [];
      }
      const kind =
        action === PagerDutyEventAction.trigger ? AlertEventKind.trigger : AlertEventKind.resolve;
      return [{ kind, checks: [checkName], scope }];
    });
  }

  /**
   * Builds the event and makes one POST of it.
   *
   * @param event - a `trigger` or `resolve` event of one check.
   * @param signal - aborts the POST.
   * @returns delivered for a `2xx`; `429`, `5xx` and a network error are retryable and a `400` is not; an unset
   *   routing key is not attempted. `incidentStatus` is set whenever the POST was made.
   */
  async deliver(event: IAlertEvent, signal: AbortSignal): Promise<IDeliveryOutcome> {
    const { scope } = event;
    const result = scope.report.checks.find(({ name }) => name === event.checks[0]);
    const variable = envReferencePattern.exec(this.destination)?.[1] ?? '';
    const routingKey = scope.environment[variable] ?? '';
    if (result === undefined) {
      return this.toNotAttempted(notSentReasons.nothingToReport);
    }
    if (routingKey === '') {
      return variable === ''
        ? this.toNotAttempted('routing key is not an {{env.NAME}} reference')
        : this.toNotAttempted(
            `routing key names ${variable}, which is not set or empty`,
            DeliveryFailureCause.secretMissing,
          );
    }
    const body = this.toBody(event.kind, routingKey, result, scope);
    const exchange = await this.httpRequester.send(
      {
        method: 'POST',
        url: this.eventsUrl,
        headers: { 'content-type': 'application/json' },
        body: new TextEncoder().encode(JSON.stringify(body)),
        timeoutMs: pagerDutyPostTimeoutMs,
        allowedHosts: [],
      },
      signal,
    );
    const secrets = [{ name: variable, value: routingKey }, ...scope.links.redactionSet.secrets];
    return this.toOutcome(exchange, {
      secrets: secrets.sort((a, b) => b.value.length - a.value.length),
    });
  }

  /** The POST's outcome, its reason redacted against the set that holds the routing key. */
  private toOutcome(exchange: IMonitorHttpExchange, set: IRedactionSet): IDeliveryOutcome {
    const status = exchange.failure === null ? exchange.status : null;
    const incidentStatus = this.events.toEventStatus(status);
    const isDelivered = incidentStatus === PagerDutyEventStatus.delivered;
    const reason = exchange.failure?.reason ?? `PagerDuty answered HTTP ${exchange.status}`;
    return {
      isDelivered,
      isAttempted: true,
      isRetryable: incidentStatus === PagerDutyEventStatus.retryable,
      retryAfterMs: null,
      httpStatus: status,
      reason: isDelivered ? null : this.redaction.redact(reason, set),
      incidentStatus,
    };
  }

  /** The body of a trigger, from the check's failing step, or of a resolve. */
  private toBody(
    kind: AlertEventKind,
    routingKey: string,
    result: IMonitorCheckResult,
    scope: IAlertScope,
  ): IPagerDutyEvent {
    if (kind === AlertEventKind.resolve) {
      return this.events.toResolveEvent(routingKey, this.config.dedupKeyPrefix, result.name);
    }
    return this.events.toTriggerEvent(
      routingKey,
      this.config.severity,
      this.config.dedupKeyPrefix,
      this.toIncidentSource(result, scope),
    );
  }

  /** What a trigger is built from: the check's first failed step and the run that saw it. */
  private toIncidentSource(
    result: IMonitorCheckResult,
    scope: IAlertScope,
  ): IPagerDutyIncidentSource {
    const failedStep = result.steps.find(({ status }) => status === MonitorStepStatus.failed);
    const stepLabel = failedStep?.label ?? null;
    const failure = failedStep?.failure?.reason ?? null;
    return {
      checkName: result.name,
      summary: this.toSummary(result, stepLabel, failure),
      stepLabel,
      failure,
      runId: scope.report.runId ?? '',
      location: scope.report.location ?? defaultMonitorLocation,
      label: scope.report.label,
      startedAt: scope.report.startedAt,
    };
  }

  /** The incident's one line: the check, how it ended, the failed step and its failure when there are any. */
  private toSummary(
    result: IMonitorCheckResult,
    stepLabel: string | null,
    failure: string | null,
  ): string {
    const where = stepLabel === null ? '' : ` at step ${stepLabel}`;
    const cause = failure === null ? '' : `: ${failure}`;
    return `${result.name} ${result.status}${where}${cause}`;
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
