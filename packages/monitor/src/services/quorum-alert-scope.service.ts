import { AlertChannelKind } from '../enums/alert-channel-kind.enum.js';
import { AlertClaimKind } from '../enums/alert-claim-kind.enum.js';
import { AlertEventKind } from '../enums/alert-event-kind.enum.js';
import { DeliveryStatus } from '../enums/delivery-status.enum.js';
import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import { MonitorNotifyMode } from '../enums/monitor-notify-mode.enum.js';
import { QuorumAlertRole } from '../enums/quorum-alert-role.enum.js';
import type { IAlertClaim } from '../interfaces/i-alert-claim.js';
import type { IAlertRoute } from '../interfaces/i-alert-route.js';
import type { IAlertScope } from '../interfaces/i-alert-scope.js';
import type { ICheckTransition } from '../interfaces/i-check-transition.js';
import type { IDeliveryResult } from '../interfaces/i-delivery-result.js';
import type { IMonitorCheckState } from '../interfaces/i-monitor-check-state.js';
import type { IMonitorState } from '../interfaces/i-monitor-state.js';
import type { IQuorumOutcome } from '../interfaces/i-quorum-outcome.js';

/** Code-unit order, so lists never depend on the host's locale. */
const compareText = (left: string, right: string): number =>
  left < right ? -1 : Number(left > right);

/** The roles that send nothing about a change from this location. */
const quietRoles: ReadonlySet<QuorumAlertRole> = new Set([
  QuorumAlertRole.held,
  QuorumAlertRole.deduplicated,
]);

/** The roles whose change this location claimed, and so sends, or keeps sending (its own retries and repeats). */
const claimedRoles: ReadonlySet<QuorumAlertRole> = new Set([
  QuorumAlertRole.opened,
  QuorumAlertRole.resolved,
  QuorumAlertRole.owned,
]);

/** What another location sent for a claim, per channel kind: the event its channel plans for that change. */
const deduplicatedEvents: Readonly<
  Record<AlertChannelKind, Readonly<Record<AlertClaimKind, AlertEventKind>>>
> = {
  [AlertChannelKind.slack]: {
    [AlertClaimKind.open]: AlertEventKind.run,
    [AlertClaimKind.resolve]: AlertEventKind.run,
  },
  [AlertChannelKind.email]: {
    [AlertClaimKind.open]: AlertEventKind.run,
    [AlertClaimKind.resolve]: AlertEventKind.run,
  },
  [AlertChannelKind.pagerduty]: {
    [AlertClaimKind.open]: AlertEventKind.trigger,
    [AlertClaimKind.resolve]: AlertEventKind.resolve,
  },
  [AlertChannelKind.webhook]: {
    [AlertClaimKind.open]: AlertEventKind.failed,
    [AlertClaimKind.resolve]: AlertEventKind.recovered,
  },
};

/** What a transition says of a check this location has seen no change of. */
const unchanged: Omit<ICheckTransition, 'checkName'> = {
  isRecovered: false,
  isNewlyFailing: false,
  failedRuns: 0,
  failingSince: null,
  missedRuns: 0,
  lastRunAt: null,
  gapMs: null,
  intervalMs: null,
};

/**
 * Presents a run's quorum verdicts to the alert channels (F48 M17, design 2 §7.5): what each channel is told about
 * each check, so the channels plan from the quorum's changes with no knowledge of it, and what each delivery records.
 *
 * @remarks
 * A check alerting `alone`, or `owned` by the location that claimed its newest change, is presented as today, so the
 * claiming location keeps its channels' own retries and repeats (ruling R18's PagerDuty retry, Slack's message on each
 * failing run, design 2 §9 item 6). An `opened` check is presented as failing for the first time and a
 * `resolved` one as recovered with an incident open on the channel, so Slack, email, PagerDuty and webhooks send the
 * change once, from the location that claimed it. A `held` or `deduplicated` check is left out of the channel, so no
 * location repeats a change and one location failing alone sends nothing; with `notify: every-run` it stays, presented
 * as unchanged, so each location still sends its own every-run message (design 2 §7.7). Its missed runs are not
 * reported under a quorum: other locations cover the runs one location missed.
 */
export class QuorumAlertScopeService {
  /**
   * The channel's view of the run under the quorum.
   *
   * @param routeName - the channel's name, under which an incident is presented open for a resolve.
   * @param outcome - the run's quorum outcome; `null` or absent leaves the scope as it is.
   * @param scope - what the channel is told without a quorum.
   * @returns the scope with its checks, transitions and previous state presented per verdict.
   */
  scopeRoute(
    routeName: string,
    outcome: IQuorumOutcome | null | undefined,
    scope: IAlertScope,
  ): IAlertScope {
    if (outcome === null || outcome === undefined) {
      return scope;
    }
    const roles = new Map(outcome.verdicts.map(({ checkName, role }) => [checkName, role]));
    const roleOf = (name: string): QuorumAlertRole => roles.get(name) ?? QuorumAlertRole.alone;
    const kept = scope.checkNames.flatMap((name, index) => {
      const mode = scope.notifyModes[index] ?? MonitorNotifyMode.failures;
      return quietRoles.has(roleOf(name)) && mode !== MonitorNotifyMode.everyRun
        ? []
        : [{ name, mode }];
    });
    return {
      ...scope,
      checkNames: kept.map(({ name }) => name),
      notifyModes: kept.map(({ mode }) => mode),
      transitions: this.presentTransitions(scope, roleOf),
      previous: this.presentPrevious(scope, routeName, roleOf),
    };
  }

  /**
   * Stamps a channel's deliveries with the claim behind them, and records the changes another location sent.
   *
   * @param deliveries - the channel's deliveries this run.
   * @param route - the channel and its checks.
   * @param outcome - the run's quorum outcome; `null` or absent leaves the deliveries as they are.
   * @returns each delivery about a check this location claimed with `claimedBy` this location, then one
   *   `deduplicated` delivery per check of the route another location's claim sent, `claimedBy` that location.
   */
  stampDeliveries(
    deliveries: readonly IDeliveryResult[],
    route: IAlertRoute,
    outcome: IQuorumOutcome | null | undefined,
  ): IDeliveryResult[] {
    if (outcome === null || outcome === undefined) {
      return [...deliveries];
    }
    const verdicts = new Map(outcome.verdicts.map((verdict) => [verdict.checkName, verdict]));
    const stamped = deliveries.map((delivery) =>
      delivery.checks.some((name) =>
        claimedRoles.has(verdicts.get(name)?.role ?? QuorumAlertRole.alone),
      )
        ? { ...delivery, claimedBy: outcome.location }
        : delivery,
    );
    const deduplicated = route.checkNames.flatMap((name) => {
      const verdict = verdicts.get(name);
      return verdict?.role === QuorumAlertRole.deduplicated && verdict.claim !== null
        ? [this.toDeduplicated(route, verdict.claim)]
        : [];
    });
    return [...stamped, ...deduplicated];
  }

  /**
   * The transitions the channel sees: as today for `alone` and `owned` checks, a first failure for an `opened` one, a
   * recovery for a `resolved` one (its own when this location recovered, else one with no failed runs of its own),
   * none for the rest.
   */
  private presentTransitions(
    scope: IAlertScope,
    roleOf: (name: string) => QuorumAlertRole,
  ): ICheckTransition[] {
    return scope.checkNames
      .flatMap((checkName): ICheckTransition[] => {
        const role = roleOf(checkName);
        const own = scope.transitions.find((transition) => transition.checkName === checkName);
        if (role === QuorumAlertRole.opened) {
          return [this.toFirstFailure(checkName, own, scope.report.startedAt)];
        }
        if (role === QuorumAlertRole.resolved) {
          return [this.toRecovery(checkName, own)];
        }
        return own === undefined || quietRoles.has(role) ? [] : [own];
      })
      .sort((left, right) => compareText(left.checkName, right.checkName));
  }

  /**
   * An opened check's first failure, as of this run even when this location saw it fail before the quorum agreed; the
   * runs this location missed stay in it.
   */
  private toFirstFailure(
    checkName: string,
    own: ICheckTransition | undefined,
    startedAt: string,
  ): ICheckTransition {
    return {
      ...(own ?? { ...unchanged, checkName }),
      isNewlyFailing: true,
      failingSince: new Date(startedAt),
    };
  }

  /** A resolved check's recovery: its own when this location recovered, else one with no failed runs of its own. */
  private toRecovery(checkName: string, own: ICheckTransition | undefined): ICheckTransition {
    if (own === undefined) {
      return { ...unchanged, checkName, isRecovered: true };
    }
    return own.isRecovered
      ? own
      : { ...own, isRecovered: true, failedRuns: 0, failingSince: null, missedRuns: 0 };
  }

  /**
   * The previous state the channel sees: an `opened` check with no entry (it fails for the first time), a `resolved`
   * one with the channel's incident open, a quiet every-run check as unchanged (open while failing, closed while
   * passing), and every other entry as it is.
   */
  private presentPrevious(
    scope: IAlertScope,
    routeName: string,
    roleOf: (name: string) => QuorumAlertRole,
  ): IMonitorState {
    const entries = new Map(scope.previous.checks.map((entry) => [entry.name, entry]));
    for (const name of scope.checkNames) {
      const role = roleOf(name);
      const status = scope.report.checks.find((check) => check.name === name)?.status;
      if (role === QuorumAlertRole.opened) {
        entries.delete(name);
      } else if (
        role === QuorumAlertRole.resolved ||
        (quietRoles.has(role) && status !== MonitorCheckStatus.passed)
      ) {
        entries.set(
          name,
          this.withOpenIncident(entries.get(name), name, routeName, scope.report.startedAt),
        );
      } else if (quietRoles.has(role)) {
        this.closeIncident(entries, name, routeName);
      }
    }
    return {
      ...scope.previous,
      checks: [...entries.values()].sort((left, right) => compareText(left.name, right.name)),
    };
  }

  /** An entry failing with the channel's incident open; a check with no entry gets one failing since `startedAt`. */
  private withOpenIncident(
    entry: IMonitorCheckState | undefined,
    name: string,
    routeName: string,
    startedAt: string,
  ): IMonitorCheckState {
    const base: IMonitorCheckState = entry ?? {
      name,
      lastRunAt: startedAt,
      lastStatus: MonitorCheckStatus.failed,
      consecutiveFailures: 1,
      failingSince: startedAt,
      scheduleIntervalMs: null,
    };
    return {
      ...base,
      consecutiveFailures: Math.max(1, base.consecutiveFailures),
      openIncidents: [...new Set([...(base.openIncidents ?? []), routeName])].sort(compareText),
    };
  }

  /** Presents a passing quiet check as passing with no incident open on the channel. */
  private closeIncident(
    entries: Map<string, IMonitorCheckState>,
    name: string,
    routeName: string,
  ): void {
    const entry = entries.get(name);
    if (entry === undefined) {
      return;
    }
    const { openIncidents = [], ...rest } = entry;
    const open = openIncidents.filter((channel) => channel !== routeName);
    entries.set(name, {
      ...rest,
      consecutiveFailures: 0,
      failingSince: null,
      ...(open.length === 0 ? {} : { openIncidents: open }),
    });
  }

  /** The `deduplicated` delivery of a change another location's claim sent on this channel. */
  private toDeduplicated(route: IAlertRoute, claim: IAlertClaim): IDeliveryResult {
    return {
      channel: route.name,
      kind: route.kind,
      event: deduplicatedEvents[route.kind][claim.kind],
      checks: [claim.check],
      status: DeliveryStatus.deduplicated,
      attempts: 0,
      httpStatus: null,
      reason: null,
      claimedBy: claim.location,
    };
  }
}
