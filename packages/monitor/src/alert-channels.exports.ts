/**
 * The alert-channel part of `@stainlex/monitor`'s public surface (F48, M17), re-exported whole by `index.ts`: the
 * alert-channel port, its Slack adapter, the factory core and the runners bind, the delivery shapes, the mail
 * transport port and its message shapes for the email channel, and the Standard Webhooks v1 signing helpers for the
 * webhook channel. Kept in its own file so the package barrel stays under the file-size cap as M17 tasks add exports;
 * every name here is part of the package's exports exactly as if `index.ts` listed it.
 */
export type { IMailMessage } from './interfaces/i-mail-message.js';
export type { IMailSendOutcome } from './interfaces/i-mail-send-outcome.js';
export type { IMailTransport } from './ports/mail-transport.port.js';
export {
  buildWebhookHeaders,
  deriveWebhookId,
  isWebhookSecret,
  signStandardWebhook,
} from './services/standard-webhook-signature.function.js';
export type { IWebhookHeaders } from './interfaces/i-webhook-headers.js';
export { createAlertChannel } from './alert-channel.wiring.js';
export { AlertChannelKind } from './enums/alert-channel-kind.enum.js';
export { AlertEventKind } from './enums/alert-event-kind.enum.js';
export { DeliveryStatus } from './enums/delivery-status.enum.js';
export type { IAlertEvent } from './interfaces/i-alert-event.js';
export type { IAlertScope } from './interfaces/i-alert-scope.js';
export type { IDeliveryOutcome } from './interfaces/i-delivery-outcome.js';
export type { IDeliveryResult } from './interfaces/i-delivery-result.js';
export type { IRunDeliveries } from './interfaces/i-run-deliveries.js';
export type { IAlertChannel } from './ports/alert-channel.port.js';
export { EmailAlertChannel } from './services/email.alert-channel.js';
export { PagerDutyAlertChannel } from './services/pagerduty.alert-channel.js';
export { SlackAlertChannel } from './services/slack.alert-channel.js';
export { WebhookEventType } from './enums/webhook-event-type.enum.js';
export type {
  IWebhookCheckData,
  IWebhookEventBody,
  IWebhookEventData,
} from './interfaces/i-webhook-event-body.js';
export { WebhookAlertChannel } from './services/webhook.alert-channel.js';
