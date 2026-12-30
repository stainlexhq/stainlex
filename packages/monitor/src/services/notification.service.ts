import { DomainException } from '@stainlex/diagnostics';

import { alertPostSpacingMs, alertProviderNames } from '../constants/alert-delivery.constant.js';
import { notSentReasons } from '../constants/monitor-run-links.constant.js';
import {
  slackDefaultRetryAfterMs,
  slackMaxRetries,
  slackMaxRetryAfterMs,
} from '../constants/slack-delivery.constant.js';
import { AlertChannelKind } from '../enums/alert-channel-kind.enum.js';
import { AlertEventKind } from '../enums/alert-event-kind.enum.js';
import { DeliveryStatus } from '../enums/delivery-status.enum.js';
import { MonitorNotificationStatus } from '../enums/monitor-notification-status.enum.js';
import { MonitorNotifyMode } from '../enums/monitor-notify-mode.enum.js';
import { PagerDutyEventAction } from '../enums/pagerduty-event-action.enum.js';
import type { IAlertEvent } from '../interfaces/i-alert-event.js';
import type { IAlertRoute } from '../interfaces/i-alert-route.js';
import type { IAlertScope } from '../interfaces/i-alert-scope.js';
import type { IAlertSendContext } from '../interfaces/i-alert-send-context.js';
import type { ICheckTransition } from '../interfaces/i-check-transition.js';
import type { IDeliveryOutcome } from '../interfaces/i-delivery-outcome.js';
import type { IDeliveryResult } from '../interfaces/i-delivery-result.js';
import type { ILoadedCheck } from '../interfaces/i-loaded-check.js';
import type { IMonitorModuleParts } from '../interfaces/i-monitor-module-parts.js';
import type { IMonitorNotificationResult } from '../interfaces/i-monitor-notification-result.js';
import type { IMonitorRunReport } from '../interfaces/i-monitor-run-report.js';
import type { IMonitorSettingsFile } from '../interfaces/i-monitor-settings-file.js';
import type { IRunCompletionScope } from '../interfaces/i-run-completion-scope.js';
import type { IRunDeliveries } from '../interfaces/i-run-deliveries.js';
import type { IAlertChannel } from '../ports/alert-channel.port.js';
import type { ITimer } from '../ports/timer.port.js';
import { QuorumAlertScopeService } from './quorum-alert-scope.service.js';
import { SlackRunContextService } from './slack-run-context.service.js';

/** Code-unit order, so routes and checks never depend on the host's locale. */
const compareText = (left: string, right: string): number =>
  left < right ? -1 : Number(left > right);

/** A delivery's status as a notification's: a delivery another location sent was not sent from here. */
const notificationStatusByDelivery: Readonly<Record<DeliveryStatus, MonitorNotificationStatus>> = {
  [DeliveryStatus.sent]: MonitorNotificationStatus.sent,
  [DeliveryStatus.failed]: MonitorNotificationStatus.failed,
  [DeliveryStatus.notSent]: MonitorNotificationStatus.notSent,
  [DeliveryStatus.deduplicated]: MonitorNotificationStatus.notSent,
};

/**
 * Delivers a run's alerts (F48, design §6, M17 design §5.3–§5.4): routes the checks to their channels, then per
 * channel plans its messages, spaces the messages to one destination, retries what the provider asks to have again
 * and turns every outcome into one delivery.
 *
 * @remarks
 * The fan-out knows no channel kind: each channel comes from the `alertChannels` part and renders and sends its own
 * messages. A check's own `slack:` route comes first, as today, then the `config.yml` channels by name. The Slack
 * deliveries are also returned as today's `notifications`.
 */
export class NotificationService {
  private readonly slackContext = new SlackRunContextService();

  private readonly quorum = new QuorumAlertScopeService();

  /**
   * @param createChannel - builds the channel of one route; `null` for a kind this runtime cannot send.
   * @param timer - the only way to wait.
   */
  constructor(
    private readonly createChannel: IMonitorModuleParts['alertChannels'],
    private readonly timer: ITimer,
  ) {}

  /**
   * Delivers the run's messages, channel after channel, unless `--no-notify`.
   *
   * @param draft - the run's report, redacted, with the transitions applied.
   * @param transitions - what changed for each check since the previous run.
   * @param scope - the request (environment, `--no-notify`), the selected checks, the settings, the links and the
   *   quorum's verdicts, which decide what each channel is told (M17 design 2 §7.5); and the run's deadline, which
   *   ends every channel in time for the writes.
   * @param signal - stops the waits and the sends.
   * @returns one delivery per channel message (a channel with none gets one `notSent`), and the Slack ones as
   *   notifications; a failure is a `failed` delivery with its reason, never a throw.
   */
  async deliver(
    draft: IMonitorRunReport,
    transitions: readonly ICheckTransition[],
    scope: IRunCompletionScope,
    signal: AbortSignal,
  ): Promise<IRunDeliveries> {
    const routes = this.buildRoutes(scope.selected, scope.settings);
    const outcome: IRunDeliveries = {
      deliveries: [],
      notifications: [],
      incidentOutcomes: [],
      routedChannels: scope.isSettingsInvalid
        ? new Map()
        : this.indexRoutedChannels(scope.selected, routes),
    };
    const context: IAlertSendContext = {
      sentTo: new Set(),
      incidentOutcomes: outcome.incidentOutcomes,
      stalledChannels: new Set(),
      signal,
    };
    for (const [index, route] of routes.entries()) {
      const channel = this.createChannel(route.name, route.config);
      if (channel === null) {
        outcome.deliveries.push(this.toNotSent(route, notSentReasons.channelUnavailable));
        continue;
      }
      const bounded = scope.deadline?.boundChannel(channel, routes.length - index) ?? channel;
      const alertScope = this.quorum.scopeRoute(route.name, scope.quorum, {
        report: draft,
        transitions: transitions.filter(({ checkName }) => route.checkNames.includes(checkName)),
        checkNames: route.checkNames,
        notifyModes: route.notifyModes,
        links: scope.links,
        previous: scope.previous,
        environment: scope.request.environment,
      });
      const deliveries = scope.request.isNotifying
        ? await this.deliverToChannel(bounded, route, alertScope, context)
        : [this.toNotSent(route, notSentReasons.notNotifying)];
      outcome.deliveries.push(...this.quorum.stampDeliveries(deliveries, route, scope.quorum));
      if (channel.kind === AlertChannelKind.slack) {
        outcome.notifications.push(
          ...deliveries.map((delivery) => this.toNotification(channel, delivery)),
        );
      }
    }
    return outcome;
  }

  /** Each selected check's name to the names of the routes that carry it, `[]` when none does. */
  private indexRoutedChannels(
    checks: readonly ILoadedCheck[],
    routes: readonly IAlertRoute[],
  ): Map<string, string[]> {
    return new Map(
      checks.map(({ file }) => [
        file.name,
        routes.filter(({ checkNames }) => checkNames.includes(file.name)).map(({ name }) => name),
      ]),
    );
  }

  /**
   * The run's routes: each check's own `slack:` webhook, grouped as today (appendix 2 §J.5), then each `config.yml`
   * channel by name with the checks that name it in `alerts:`, or that have no `alerts:` when it is `default: true`.
   * `alerts: []` routes a check to no channel of `config.yml`. A channel no selected check routes to is left out.
   */
  private buildRoutes(
    checks: readonly ILoadedCheck[],
    settings: IMonitorSettingsFile,
  ): IAlertRoute[] {
    const own = this.slackContext.buildRoutes(checks).map((route): IAlertRoute => ({
      name: route.webhookReference,
      kind: AlertChannelKind.slack,
      config: { slack: { webhook: route.webhookReference } },
      checkNames: route.checkNames,
      notifyModes: route.notifyModes,
    }));
    const named = Object.entries(settings.channels ?? {})
      .sort(([left], [right]) => compareText(left, right))
      .flatMap(([name, config]): IAlertRoute[] => {
        const routed = checks
          .filter(({ file }) =>
            file.alerts === undefined ? config.default === true : file.alerts.includes(name),
          )
          .sort((left, right) => compareText(left.file.name, right.file.name));
        const kind = Object.values(AlertChannelKind).find(
          (candidate) => config[candidate] !== undefined,
        );
        if (routed.length === 0 || kind === undefined) {
          return [];
        }
        return [
          {
            name,
            kind,
            config,
            checkNames: routed.map(({ file }) => file.name),
            notifyModes: routed.map(({ file }) => file.notify ?? MonitorNotifyMode.failures),
          },
        ];
      });
    return [...own, ...named];
  }

  /** Plans the channel's events and delivers each, spacing two messages to one destination by the kind's gap. */
  private async deliverToChannel(
    channel: IAlertChannel,
    route: IAlertRoute,
    alertScope: IAlertScope,
    context: IAlertSendContext,
  ): Promise<IDeliveryResult[]> {
    const events = channel.planEvents(alertScope);
    if (events.length === 0) {
      return [this.toNotSent(route, notSentReasons.nothingToReport)];
    }
    const destination = `${channel.kind} ${channel.destination}`;
    const deliveries: IDeliveryResult[] = [];
    for (const event of events) {
      if (context.sentTo.has(destination) && alertPostSpacingMs[channel.kind] > 0) {
        await this.timer.wait(alertPostSpacingMs[channel.kind], context.signal);
      }
      context.sentTo.add(destination);
      deliveries.push(await this.deliverGuarded(channel, route, event, context));
    }
    return deliveries;
  }

  /**
   * Delivers one event, turning a channel that throws into a `failed` delivery so the run's other events and channels
   * are still sent. A throw while the run is aborted is the interruption itself and is rethrown. The reason names the
   * error's code or name, never its message, which a channel may have built from a secret.
   */
  private async deliverGuarded(
    channel: IAlertChannel,
    route: IAlertRoute,
    event: IAlertEvent,
    context: IAlertSendContext,
  ): Promise<IDeliveryResult> {
    try {
      return await this.deliverEvent(channel, route, event, context);
    } catch (error) {
      if (context.signal.aborted) {
        throw error;
      }
      let cause = 'Error';
      if (error instanceof DomainException) {
        cause = error.code;
      } else if (error instanceof Error) {
        cause = error.name;
      }
      context.stalledChannels.add(route.name);
      return this.toDelivery(
        route,
        event,
        {
          isDelivered: false,
          isAttempted: true,
          isRetryable: false,
          retryAfterMs: null,
          httpStatus: null,
          reason: `${alertProviderNames[channel.kind]} delivery threw: ${cause}`,
        },
        1,
      );
    }
  }

  /**
   * Delivers one event: sends, then retries what the provider asks to have again after its `Retry-After` (else
   * 30 s) at most `slackMaxRetries` times; a `Retry-After` over `slackMaxRetryAfterMs` is not waited for, and the
   * reason says so. Once an event of the channel ends retryable, the channel is stalled for the rest of the run (its
   * breaker, ruling R34): its later events are sent once with no waits, so an outage costs one retry budget, not one
   * per event.
   */
  private async deliverEvent(
    channel: IAlertChannel,
    route: IAlertRoute,
    event: IAlertEvent,
    context: IAlertSendContext,
  ): Promise<IDeliveryResult> {
    const { signal } = context;
    const maxRetries = context.stalledChannels.has(route.name) ? 0 : slackMaxRetries;
    let outcome = await channel.deliver(event, signal);
    let attempts = Number(outcome.isAttempted);
    for (
      let retry = 0;
      retry < maxRetries && outcome.isRetryable && !outcome.isDelivered;
      retry += 1
    ) {
      const waitMs = outcome.retryAfterMs ?? slackDefaultRetryAfterMs;
      if (waitMs > slackMaxRetryAfterMs) {
        const provider = alertProviderNames[channel.kind];
        outcome = {
          ...outcome,
          reason: `${provider} asked to retry after ${waitMs / 1000} s, over the ${slackMaxRetryAfterMs / 1000} s limit`,
        };
        break;
      }
      await this.timer.wait(waitMs, signal);
      outcome = await channel.deliver(event, signal);
      attempts += Number(outcome.isAttempted);
    }
    this.recordOutcome(context, route, event, outcome);
    return this.toDelivery(route, event, outcome, attempts);
  }

  /**
   * Notes how an event ended: a retryable end stalls the channel for the run, and a PagerDuty event's end is kept for
   * the state's `openIncidents` (other kinds set no `incidentStatus`).
   */
  private recordOutcome(
    { incidentOutcomes, stalledChannels }: IAlertSendContext,
    route: IAlertRoute,
    event: IAlertEvent,
    outcome: IDeliveryOutcome,
  ): void {
    if (outcome.isRetryable && !outcome.isDelivered) {
      stalledChannels.add(route.name);
    }
    if (outcome.incidentStatus === undefined) {
      return;
    }
    const action =
      event.kind === AlertEventKind.trigger
        ? PagerDutyEventAction.trigger
        : PagerDutyEventAction.resolve;
    for (const checkName of event.checks) {
      incidentOutcomes.push({
        checkName,
        channelName: route.name,
        action,
        status: outcome.incidentStatus,
      });
    }
  }

  /** The delivery of an event's last outcome. */
  private toDelivery(
    route: IAlertRoute,
    event: IAlertEvent,
    outcome: IDeliveryOutcome,
    attempts: number,
  ): IDeliveryResult {
    return {
      channel: route.name,
      kind: route.kind,
      event: event.kind,
      checks: [...event.checks],
      status: outcome.isDelivered ? DeliveryStatus.sent : DeliveryStatus.failed,
      attempts,
      httpStatus: outcome.httpStatus,
      reason: outcome.isDelivered ? null : (outcome.reason ?? 'not delivered'),
      claimedBy: null,
      ...(outcome.failureCause === undefined ? {} : { failureCause: outcome.failureCause }),
    };
  }

  /** A route's `notSent` delivery: nothing was attempted, so it is about no check. */
  private toNotSent(route: IAlertRoute, reason: string): IDeliveryResult {
    return {
      channel: route.name,
      kind: route.kind,
      event: AlertEventKind.run,
      checks: [],
      status: DeliveryStatus.notSent,
      attempts: 0,
      httpStatus: null,
      reason,
      claimedBy: null,
    };
  }

  /** A Slack delivery as today's notification: its webhook reference, status and reason. */
  private toNotification(
    channel: IAlertChannel,
    delivery: IDeliveryResult,
  ): IMonitorNotificationResult {
    return {
      webhook: channel.destination,
      status: notificationStatusByDelivery[delivery.status],
      reason: delivery.reason,
    };
  }
}
