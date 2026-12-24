import { AlertEventKind } from '../enums/alert-event-kind.enum.js';
import { WebhookEventType } from '../enums/webhook-event-type.enum.js';

/** How long one POST to a user's webhook may take, in milliseconds. */
export const webhookPostTimeoutMs = 10_000;

/** The lowest status that means the receiver accepted a delivery. */
export const webhookAcceptedStatusFloor = 200;

/** The first status above the accepted range. */
export const webhookAcceptedStatusCeiling = 300;

/** The status a receiver answers when it is called too fast; retried. */
export const webhookTooManyRequestsStatus = 429;

/** The lowest server-error status; this and every status above it is retried. */
export const webhookServerErrorStatus = 500;

/** The reason of a delivery whose event has no check in the report. */
export const webhookNothingToReportReason = 'nothing to report';

/**
 * The `check` value `deriveWebhookId` takes for `run.completed`, which has no check: it cannot equal a check event's
 * value, which is `<type>:<check name>`, so the run's message never shares an id with a check's.
 */
export const webhookRunCheckKey = 'run.completed';

/** The body `type` of each event kind a webhook channel plans. */
export const webhookEventTypes: Readonly<Partial<Record<AlertEventKind, WebhookEventType>>> = {
  [AlertEventKind.failed]: WebhookEventType.checkFailed,
  [AlertEventKind.recovered]: WebhookEventType.checkRecovered,
  [AlertEventKind.missedRuns]: WebhookEventType.checkMissedRuns,
  [AlertEventKind.run]: WebhookEventType.runCompleted,
};
