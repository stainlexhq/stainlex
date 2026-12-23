/**
 * The headers of one signed webhook delivery (F48, appendix D.3, Standard Webhooks v1).
 */
export interface IWebhookHeaders {
  /** `application/json`. */
  readonly 'content-type': string;
  /** The message id, equal to the body's `id` and stable across retries. */
  readonly 'webhook-id': string;
  /** The signing time as Unix seconds, in decimal. */
  readonly 'webhook-timestamp': string;
  /** `v1,<base64 HMAC-SHA256 of "id.timestamp.body">`. */
  readonly 'webhook-signature': string;
}
