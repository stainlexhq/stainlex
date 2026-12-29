import { webhookEventTypes } from '../constants/webhook-alert.constant.js';
import { AlertEventKind } from '../enums/alert-event-kind.enum.js';
import { MonitorStepStatus } from '../enums/monitor-step-status.enum.js';
import type { IAlertEvent } from '../interfaces/i-alert-event.js';
import type { ICheckTransition } from '../interfaces/i-check-transition.js';
import type { IMonitorCheckResult } from '../interfaces/i-monitor-check-result.js';
import type { IMonitorRunReport } from '../interfaces/i-monitor-run-report.js';
import type { IMonitorStepResult } from '../interfaces/i-monitor-step-result.js';
import type { ISlackRunLinks } from '../interfaces/i-slack-run-links.js';
import type {
  IWebhookCheckData,
  IWebhookEventBody,
  IWebhookEventData,
} from '../interfaces/i-webhook-event-body.js';

/**
 * Builds the body of one signed webhook event from the run's report (F48, M17 appendix §D.3).
 *
 * @remarks
 * Pure. The report is redacted already, so the body holds no secret.
 */
export class WebhookEventBodyService {
  /**
   * Builds the body of an event.
   *
   * @param event - the planned event; a check event names one check, `run.completed` none.
   * @param webhookId - the `webhook-id`, which the body carries as its `id`.
   * @returns the body, or `null` when the kind is not a webhook event or its check is not in the report.
   */
  build(event: IAlertEvent, webhookId: string): IWebhookEventBody | null {
    const type = webhookEventTypes[event.kind];
    if (type === undefined) {
      return null;
    }
    const check = this.describeCheck(event);
    if (check === null && event.kind !== AlertEventKind.run) {
      return null;
    }
    const { report, links } = event.scope;
    return {
      type,
      id: webhookId,
      timestamp: report.finishedAt,
      data: this.toData(report, links, check),
    };
  }

  /** The `data` of the body. */
  private toData(
    report: IMonitorRunReport,
    links: ISlackRunLinks,
    check: IWebhookCheckData | null,
  ): IWebhookEventData {
    return {
      runId: report.runId ?? report.startedAt,
      location: report.location ?? 'default',
      label: report.label,
      check,
      reportLocation: links.viewRunUrl ?? links.reportPath,
    };
  }

  /** The check a check event is about; `null` for `run.completed` or a check the report lacks. */
  private describeCheck(event: IAlertEvent): IWebhookCheckData | null {
    const [name] = event.checks;
    const check = event.scope.report.checks.find((candidate) => candidate.name === name);
    if (event.kind === AlertEventKind.run || check === undefined) {
      return null;
    }
    const transition = event.scope.transitions.find(({ checkName }) => checkName === name);
    return this.toCheckData(check, transition, this.resolveFailingSince(event, transition));
  }

  /** The check's part of the body. */
  private toCheckData(
    check: IMonitorCheckResult,
    transition: ICheckTransition | undefined,
    failingSince: string | null,
  ): IWebhookCheckData {
    const step = check.steps.find(({ status }) => status === MonitorStepStatus.failed);
    return {
      name: check.name,
      status: check.status,
      failureSummary: this.summarizeFailure(step),
      step: step?.label ?? null,
      attempts: check.attempts,
      failingSince,
      missedRuns: transition?.missedRuns ?? check.missedRuns,
    };
  }

  /**
   * When the outage began: the transition's, for a check that started failing or recovered. A `check.missedRuns` event
   * reports the runs before this one, so it has none when the check only started failing now.
   */
  private resolveFailingSince(
    event: IAlertEvent,
    transition: ICheckTransition | undefined,
  ): string | null {
    const isBeforeOutage =
      event.kind === AlertEventKind.missedRuns && transition?.isNewlyFailing === true;
    return isBeforeOutage ? null : (transition?.failingSince?.toISOString() ?? null);
  }

  /** The first failure of a step in one line: why it failed, else its first failed assertion. */
  private summarizeFailure(step: IMonitorStepResult | undefined): string | null {
    const reason = step?.failure?.reason;
    if (reason !== undefined) {
      return reason;
    }
    const assertion = step?.assertions.find(({ status }) => status === MonitorStepStatus.failed);
    return assertion === undefined
      ? null
      : `${assertion.description}: expected ${assertion.expected}, got ${assertion.actual}`;
  }
}
