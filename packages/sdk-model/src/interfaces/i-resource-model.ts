import type { IDeprecationModel } from './i-deprecation-model.js';
import type { IHeaderEntryModel } from './i-header-entry-model.js';
import type { IMcpResourceExposureModel } from './i-mcp-resource-exposure-model.js';
import type { IMethodModel } from './i-method-model.js';
import type { IWebSocketMethodModel } from './i-web-socket-method-model.js';
import type { IWebhookUnwrapMethodModel } from './i-webhook-unwrap-method-model.js';

/**
 * One resource of the SDK, such as `client.accounts` or the sub-resource `client.accounts.cards`
 * (F6).
 */
export interface IResourceModel {
  /** The snake_case name from the config, for example `accounts`. A target writer cases it. */
  name: string;
  /** The resource's docstring, from `description`, or `null` when it has none. */
  description: string | null;
  /** The methods, in the config's source order. */
  methods: readonly IMethodModel[];
  /**
   * Its one WebSocket method (`type: websocket`, F14), or `null` when it declares none or none could
   * be built. A writer leaves it out for the targets in its `excludedTargets`.
   */
  webSocketMethod: IWebSocketMethodModel | null;
  /** Nested resources, in the config's source order, nested to any depth. */
  subresources: readonly IResourceModel[];
  /**
   * The targets that do not generate this resource, in the config reference's language order,
   * `node` read as `typescript`: from its own `skip` and `only` (`skip` wins when both are set) and
   * every ancestor's, so a writer never walks up the tree. A writer leaves an excluded resource out,
   * with its methods and sub-resources.
   */
  excludedTargets: readonly string[];
  /** Its deprecation, from `deprecated`, or `null` when it is not deprecated. */
  deprecation: IDeprecationModel | null;
  /**
   * `custom: true`: the resource is handed to custom code and the generator writes no
   * implementation for it (F6, F37).
   */
  isCustom: boolean;
  /**
   * `false` for `document: false`: the resource is left out of `api.md` (F34). A writer also leaves
   * out its sub-resources (controller ruling), so none of them is listed without its parent.
   */
  isDocumented: boolean;
  /**
   * `standalone_api: true`: the resource's generated types drop its ancestors' names (F7), and a
   * Python writer gives its types a package of their own (`I types/classifications/universal/`).
   */
  isStandaloneApi: boolean;
  /**
   * The `type: webhook_unwrap` methods (F17), in the config's source order. A method left out with
   * an Error (no `webhooks`, a missing operation, a body that is not JSON) is not listed.
   */
  webhookUnwrapMethods: readonly IWebhookUnwrapMethodModel[];
  /**
   * The headers every request of the resource sends (F10, M2a task 27): its own
   * `default_request_options.headers` and every ancestor's, so a writer never walks up the tree. Only
   * the last entry of each name, matched case-insensitively, is kept: the nearest resource wins over
   * an ancestor, and the later of two spellings on one resource wins (OD-24, OD-29; UNCONFIRMED). The
   * ancestors' remaining entries come first, then the resource's own, each in config order. Empty
   * when no resource on the path sets any.
   */
  defaultHeaders: readonly IHeaderEntryModel[];
  /**
   * Whether its methods become MCP tools and the tags they carry, from its own `mcp` and every
   * ancestor's (F31, D171, M8 task 708), so a writer never walks up the tree.
   */
  mcp: IMcpResourceExposureModel;
}
