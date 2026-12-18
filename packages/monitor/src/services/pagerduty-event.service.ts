import {
  pagerDutyAcceptedStatusCeiling,
  pagerDutyAcceptedStatusFloor,
  pagerDutyDedupKeyMaxLength,
  pagerDutyDefaultDedupKeyPrefix,
  pagerDutyDefaultSeverity,
  pagerDutyServerErrorStatus,
  pagerDutySummaryMaxLength,
  pagerDutyTooManyRequestsStatus,
} from '../constants/pagerduty.constant.js';
import { PagerDutyEventAction } from '../enums/pagerduty-event-action.enum.js';
import { PagerDutyEventStatus } from '../enums/pagerduty-event-status.enum.js';
import type { PagerDutySeverity } from '../enums/pagerduty-severity.enum.js';
import type { IPagerDutyEvent } from '../interfaces/i-pagerduty-event.js';
import type { IPagerDutyIncidentSource } from '../interfaces/i-pagerduty-incident-source.js';

/**
 * Builds the Events API v2 bodies a PagerDuty channel posts, and classifies PagerDuty's answers (F48, M17
 * design §5.6, appendix §D.1; PD-SEND, PD-REF, PD-OVR).
 *
 * @remarks
 * Pure: no I/O, no clock. The `dedup_key` depends only on the prefix and the check's name, so a check's trigger and
 * its resolve carry the same key from every location (G-12), and PagerDuty merges them into one incident.
 */
export class PagerDutyEventService {
  /**
   * Builds the trigger for one failing check.
   *
   * @param routingKey - the integration's routing key, already resolved from the channel's `{{env.NAME}}`.
   * @param severity - the channel's `severity`; `undefined` sends `error`.
   * @param dedupKeyPrefix - the channel's `dedupKeyPrefix`; `undefined` uses `stainlex`.
   * @param source - the failing check and the run that saw it.
   * @returns the body to post: `dedup_key` cut to 255 characters and `summary` to 1,024.
   */
  toTriggerEvent(
    routingKey: string,
    severity: PagerDutySeverity | undefined,
    dedupKeyPrefix: string | undefined,
    source: IPagerDutyIncidentSource,
  ): IPagerDutyEvent {
    return {
      routing_key: routingKey,
      event_action: PagerDutyEventAction.trigger,
      dedup_key: this.toDedupKey(dedupKeyPrefix, source.checkName),
      payload: {
        summary: this.toSummary(source.summary),
        source: `${source.location} · ${source.label}`,
        severity: severity ?? pagerDutyDefaultSeverity,
        timestamp: source.startedAt,
        component: source.checkName,
        custom_details: {
          stepLabel: source.stepLabel,
          failure: source.failure,
          runId: source.runId,
          location: source.location,
        },
      },
    };
  }

  /**
   * Builds the resolve for one recovered check: no `payload`, as PagerDuty reads one on a trigger only.
   *
   * @param routingKey - the integration's routing key, already resolved from the channel's `{{env.NAME}}`.
   * @param dedupKeyPrefix - the channel's `dedupKeyPrefix`; `undefined` uses `stainlex`.
   * @param checkName - the recovered check's name.
   * @returns the body to post, with the same `dedup_key` as the check's trigger.
   */
  toResolveEvent(
    routingKey: string,
    dedupKeyPrefix: string | undefined,
    checkName: string,
  ): IPagerDutyEvent {
    return {
      routing_key: routingKey,
      event_action: PagerDutyEventAction.resolve,
      dedup_key: this.toDedupKey(dedupKeyPrefix, checkName),
    };
  }

  /**
   * Classifies PagerDuty's answer to one event (PD-OVR, ruling R18): `2xx` is delivered; `429`, any `5xx` and a
   * network error (no status) are retryable; `400` and every other status are refused for good, as the same body
   * would be refused again.
   *
   * @param status - the HTTP status PagerDuty answered; `null` when no response arrived.
   * @returns how the event ended, for `IPagerDutyIncidentOutcome.status`.
   */
  toEventStatus(status: number | null): PagerDutyEventStatus {
    if (status === null) {
      return PagerDutyEventStatus.retryable;
    }
    const isAccepted =
      status >= pagerDutyAcceptedStatusFloor && status < pagerDutyAcceptedStatusCeiling;
    const isRetryable =
      status === pagerDutyTooManyRequestsStatus || status >= pagerDutyServerErrorStatus;
    if (isAccepted) {
      return PagerDutyEventStatus.delivered;
    }
    return isRetryable ? PagerDutyEventStatus.retryable : PagerDutyEventStatus.refused;
  }

  private toDedupKey(dedupKeyPrefix: string | undefined, checkName: string): string {
    const prefix = dedupKeyPrefix ?? pagerDutyDefaultDedupKeyPrefix;
    return `${prefix}/${checkName}`.slice(0, pagerDutyDedupKeyMaxLength);
  }

  private toSummary(summary: string): string {
    return summary.length > pagerDutySummaryMaxLength
      ? `${summary.slice(0, pagerDutySummaryMaxLength - 1)}…`
      : summary;
  }
}
