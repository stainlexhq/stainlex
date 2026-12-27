import type { IMethodCliConfig } from './i-method-cli-config.js';
import type { IMethodDiscriminatorConfig } from './i-method-discriminator-config.js';
import type { IMethodDocsConfig } from './i-method-docs-config.js';
import type { IMethodMcpConfig } from './i-method-mcp-config.js';
import type { IMethodRequestOptionsConfig } from './i-method-request-options-config.js';
import type { IMethodStreamingConfig } from './i-method-streaming-config.js';
import type { IWebhookKeyOptionConfig } from './i-webhook-key-option-config.js';
/**
 * The object form of a `resources.<r>.methods.<name>` entry (F6).
 *
 * @remarks
 * Only the keys the SDK model reads are typed here: the variant, the endpoint, the alias target, the
 * per-target inclusion, deprecation and docs keys, the positional, envelope and body-name keys,
 * `paginated` (F13), `default_request_options` (F12, M2a task 28), a `websocket` method's path,
 * event and query schemas, `description` and `summary` (F14), the `streaming` block (F14, MB-2,
 * task 71), a webhook-unwrap method's keys (F17), which are typed so the keys each variant
 * cannot apply are reported, `skip_test_reason` (F35, M2c task 121), and the `mcp` (F31) and `cli`
 * (F30) blocks (M8 task 705).
 * Every other key of the object form is still reported as not yet honoured by the unhonoured-key
 * report.
 */
export interface IMethodConfig {
  /** `http` when absent; also `websocket`, `webhook_unwrap` or `alias`. */
  readonly type?: string;
  /** The `"<verb> <path>"` an `http` method binds to. */
  readonly endpoint?: string;
  /** The method of the same resource an `alias` method points to. */
  readonly to?: string;
  /** `true` skips the method in every SDK; a list skips it in those languages only. */
  readonly skip?: boolean | readonly string[];
  /** Generates the method only in these languages. */
  readonly only?: readonly string[];
  /** The deprecation message, or a map of messages by language with an optional `default`. */
  readonly deprecated?: string | Readonly<Record<string, string>>;
  /** `false` leaves the method out of snippet documentation. */
  readonly document?: boolean;
  /** The parameters written as positional arguments, in argument order; replaces the default. */
  readonly positional_params?: readonly string[];
  /**
   * The response property returned in place of the envelope, or `false` to return the envelope
   * whatever `settings.unwrap_response_fields` says. The schema also admits `true`.
   */
  readonly unwrap_response?: string | boolean;
  /** The argument that holds a request body that is not an object. */
  readonly body_param_name?: string;
  /**
   * `true` paginates the method by whichever scheme fits it, a scheme name pins that scheme, and
   * `false` never paginates it; unset, a `list` or `list_*` method is matched automatically (F13).
   */
  readonly paginated?: boolean | string;
  /**
   * A webhook-unwrap method's event names mapped to the names of the spec's `webhooks` operations;
   * empty or absent takes every operation (F17).
   */
  readonly event_types?: Readonly<Record<string, string>>;
  /**
   * The client option that holds a webhook-unwrap method's signing key: its name (`base64`), the
   * object form, or `null` for the unverified form (F17).
   */
  readonly webhook_key_opt?: string | IWebhookKeyOptionConfig | null;
  /** The property that tells webhook events apart: a name or an OpenAPI discriminator object. */
  readonly discriminator?: string | IMethodDiscriminatorConfig;
  /** The handshake path a `websocket` method connects to. */
  readonly path?: string;
  /** The schema of the events a `websocket` method's client sends, written as `openapi_uri` is. */
  readonly client_event_schema_uri?: string;
  /** The schema of the events a `websocket` method's server sends, written as `openapi_uri` is. */
  readonly server_event_schema_uri?: string;
  /** The schema of a `websocket` method's handshake query, written as `openapi_uri` is. */
  readonly query_params_schema_uri?: string;
  /** The docstring of a `websocket` or `webhook_unwrap` method. */
  readonly description?: string;
  /** The short summary of a `websocket` or `webhook_unwrap` method. */
  readonly summary?: string;
  /** The block that makes the method an SSE or JSON Lines stream (F14). */
  readonly streaming?: IMethodStreamingConfig;
  /** The method's own timeout and retry count, which beat the client's (F12 contract 2). */
  readonly default_request_options?: IMethodRequestOptionsConfig;
  /** Why the method's generated tests are skipped: everywhere, or a map of reasons by language (F35). */
  readonly skip_test_reason?: string | Readonly<Record<string, string>>;
  /** The method's snippet documentation: the response property snippets refer to (F34). */
  readonly docs?: IMethodDocsConfig;
  /**
   * Whether an MCP tool is generated for the method (F31): `false` turns it off; the object form adds
   * filter tags and overrides the tool's name and description.
   */
  readonly mcp?: boolean | IMethodMcpConfig;
  /** How the method appears as a CLI command (F30). */
  readonly cli?: IMethodCliConfig;
}
