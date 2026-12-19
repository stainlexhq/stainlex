import type { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import type { WebhookEventType } from '../enums/webhook-event-type.enum.js';

/**
 * The check a signed webhook event is about (F48, M17 appendix §D.3).
 */
export interface IWebhookCheckData {
  /** The check's name. */
  name: string;
  /** How the check ended in the run. */
  status: MonitorCheckStatus;
  /** The first failure in one redacted line; `null` when the check did not fail. */
  failureSummary: string | null;
  /** The label of the step that failed; `null` when none did. */
  step: string | null;
  /** The attempts made. */
  attempts: number;
  /** When the current run of failures began, ISO 8601; set on `check.failed` and `check.recovered`, else `null`. */
  failingSince: string | null;
  /** Runs missed since the previous one. */
  missedRuns: number;
}

/**
 * The `data` of a signed webhook event (F48, M17 appendix §D.3).
 */
export interface IWebhookEventData {
  /** The run's id. */
  runId: string;
  /** Where the run ran. */
  location: string;
  /** The run's label. */
  label: string;
  /** The check the event is about; `null` for `run.completed`. */
  check: IWebhookCheckData | null;
  /** The CI run's URL, else where the report was saved; `null` when neither is known. */
  reportLocation: string | null;
}

/**
 * The body of one signed webhook delivery (F48, M17 appendix §D.3, Standard Webhooks v1).
 */
export interface IWebhookEventBody {
  /** What the event reports. */
  type: WebhookEventType;
  /** The message id; equal to the `webhook-id` header. */
  id: string;
  /** When the run finished, ISO 8601. */
  timestamp: string;
  /** The event's details. */
  data: IWebhookEventData;
}
