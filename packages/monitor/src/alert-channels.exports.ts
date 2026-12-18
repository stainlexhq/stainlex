/**
 * The alert-channel part of `@stainlex/monitor`'s public surface (F48, M17), re-exported whole by `index.ts`: the mail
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
  signStandardWebhook,
} from './services/standard-webhook-signature.function.js';
export type { IWebhookHeaders } from './interfaces/i-webhook-headers.js';
