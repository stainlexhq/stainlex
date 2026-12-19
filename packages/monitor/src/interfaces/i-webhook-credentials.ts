/**
 * The URL and signing secret of a webhook channel, resolved from the environment at delivery (F48, M17 §D.3).
 * An unset variable resolves to an empty value; the names are kept for reasons, which never hold a value.
 */
export interface IWebhookCredentials {
  /** The variable the URL is read from; empty when the channel's `url` is not an `{{env.NAME}}` reference. */
  urlName: string;
  /** The resolved URL; empty when unset. */
  url: string;
  /** The variable the secret is read from; empty when the channel's `secret` is not an `{{env.NAME}}` reference. */
  secretName: string;
  /** The resolved secret; empty when unset. */
  secret: string;
}
