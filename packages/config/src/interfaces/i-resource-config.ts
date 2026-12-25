import type { IMethodConfig } from './i-method-config.js';
import type { IModelConfig } from './i-model-config.js';
import type { IResourceMcpConfig } from './i-resource-mcp-config.js';
import type { IResourceRequestOptionsConfig } from './i-resource-request-options-config.js';

/**
 * One `resources.<name>` entry of `stainless.yml`, as far as the SDK model reads it; also the shape
 * of every `subresources.<name>` entry.
 *
 * @remarks
 * Each map keeps the user's source order only in the config document's key positions, not in this
 * object (an integer-like key would be reordered by JavaScript), so readers take their order from
 * `IKeyPositionIndex.keyPaths()` and look values up here by name.
 */
export interface IResourceConfig {
  /** Declared models by snake_case name: a schema reference, or the object form (F7). */
  readonly models?: Record<string, string | IModelConfig>;
  /** Methods by snake_case name: the shorthand `"<verb> <path>"`, or the object form (F6). */
  readonly methods?: Record<string, string | IMethodConfig>;
  /** Nested resources by snake_case name, each of this same shape (F6). */
  readonly subresources?: Record<string, IResourceConfig>;
  /** The resource's docstring. */
  readonly description?: string;
  /** `true` hands the resource to custom code: the generator writes no implementation for it. */
  readonly custom?: boolean;
  /** `false` leaves the resource out of `api.md` (F34). */
  readonly document?: boolean;
  /** `true` skips the resource in every SDK; a list skips it in those languages only. */
  readonly skip?: boolean | readonly string[];
  /** Generates the resource only in these languages. */
  readonly only?: readonly string[];
  /** The deprecation message, or a map of messages by language with an optional `default`. */
  readonly deprecated?: string | Readonly<Record<string, string>>;
  /** `true` drops this resource and its ancestors from its inferred type names (F7). */
  readonly standalone_api?: boolean;
  /** Keeps (`true`) or drops (`false`) ancestor resource names in its inferred type names (F7). */
  readonly use_namespace_in_type_names?: boolean;
  /** The request options of every method of the resource and its sub-resources (F10). */
  readonly default_request_options?: IResourceRequestOptionsConfig;
  /**
   * Whether MCP tools are generated for the resource (F31): `false` turns them off for it and its
   * sub-resources; the object form adds filter tags its methods inherit.
   */
  readonly mcp?: boolean | IResourceMcpConfig;
}
