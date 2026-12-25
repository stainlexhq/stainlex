import type { IDeprecationModel } from './i-deprecation-model.js';
import type { IMethodCliModel } from './i-method-cli-model.js';
import type { TypeReference } from './i-type-reference.js';
import type { IWebhookKeyModel } from './i-webhook-key-model.js';

/**
 * One `type: webhook_unwrap` method (F17): it takes a webhook's raw body, verifies its Standard
 * Webhooks signature when it has a key, and parses it into the event union.
 *
 * @remarks
 * A webhook-unwrap method binds no endpoint: its events are the spec's OpenAPI 3.1 top-level
 * `webhooks` operations, so it is kept apart from the HTTP methods of `IResourceModel.methods`.
 */
export interface IWebhookUnwrapMethodModel {
  /** The snake_case name from the config, for example `unwrap`. A target writer cases it. */
  name: string;
  /**
   * The event union: one variant per webhook operation `event_types` names (every operation when it
   * is empty or absent), each typed from the operation's JSON request body schema, in
   * `event_types` order, else in the spec's `webhooks` order. A union even with one variant.
   */
  event: TypeReference;
  /**
   * The property that tells the events apart, from `discriminator` (a name, or an OpenAPI
   * discriminator object's `propertyName`), or `null` when the method sets none.
   */
  discriminator: string | null;
  /**
   * The signing key, from `webhook_key_opt`, or `null` for the unverified form: `webhook_key_opt`
   * `null` or absent, or naming no client option (`ClientOpt/NotFound`).
   */
  key: IWebhookKeyModel | null;
  /** The method's docstring, from `description` (MB-13), or `null`. */
  description: string | null;
  /** The method's short summary, from `summary` (MB-13), or `null`. */
  summary: string | null;
  /** Its deprecation, from `deprecated`, or `null` when it is not deprecated. */
  deprecation: IDeprecationModel | null;
  /**
   * The targets that do not generate it, from its own `skip` and `only` and its resource's, in the
   * config reference's language order, `node` read as `typescript`.
   */
  excludedTargets: readonly string[];
  /**
   * How its `cli` block asks for it as a command (F30): only `enabled` matters, since no command can call
   * it and the CLI says so unless it is off (M10 lane A review M3).
   */
  cli: IMethodCliModel;
  /**
   * The method's config key path, for example `resources.webhooks.methods.unwrap`, which locates a
   * writer's findings about it (it has no spec node of its own).
   */
  configKeyPath: string;
  /**
   * The JSON pointer of each webhook operation its events come from, `/webhooks/<name>/<verb>`, in
   * event order. A generated target writes their bodies, so the extension scan judges what sits
   * under them as written.
   */
  eventSpecPointers: readonly string[];
}
