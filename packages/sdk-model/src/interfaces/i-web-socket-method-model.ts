import type { IMethodCliModel } from './i-method-cli-model.js';
import type { ISecurityRequirementModel } from './i-security-requirement-model.js';
import type { TypeReference } from './i-type-reference.js';

/**
 * A resource's WebSocket method (`type: websocket`, F14): the handshake path, the events each side
 * sends and the handshake query.
 *
 * @remarks
 * A resource has at most one (`WebSocket/MultipleMethodsOnResource`). Each event type is a union
 * discriminated by one property; a variant without that property, or whose property allows more than
 * one value, is skipped with a Warning, so every variant left has one discriminator value.
 */
export interface IWebSocketMethodModel {
  /** The snake_case method name from the config, for example `connect`. */
  name: string;
  /** The handshake path from `path`, with its path parameters, for example `/realtime`. */
  path: string;
  /** The events the client sends: the union `client_event_schema_uri` names, less the skipped variants. */
  clientEvent: TypeReference;
  /** The events the server sends: the union `server_event_schema_uri` names, less the skipped variants. */
  serverEvent: TypeReference;
  /** The property that tells the client events apart: the union's `discriminator.propertyName`. */
  clientDiscriminator: string;
  /** The property that tells the server events apart: the union's `discriminator.propertyName`. */
  serverDiscriminator: string;
  /** The handshake query's type, from `query_params_schema_uri`, or `null` when it has none. */
  query: TypeReference | null;
  /** The docstring, from `description`, or `null` when it has none (MB-13). */
  description: string | null;
  /** The short summary, from `summary`, or `null` when it has none (MB-13). */
  summary: string | null;
  /**
   * The targets that do not generate this method, from its own `skip` and `only` and its resource's,
   * in the config reference's language order.
   */
  excludedTargets: readonly string[];
  /**
   * How its `cli` block asks for it as a command (F30): only `enabled` matters, since no command can call
   * it and the CLI says so unless it is off (M10 lane A review M3).
   */
  cli: IMethodCliModel;
  /** The config key path it is declared at, for example `resources.realtime.methods.connect`. */
  configKeyPath: string;
  /**
   * The security alternatives the handshake is sent under: the root `security` list (the config's,
   * else the spec's), because a websocket method has no OpenAPI operation of its own. Empty when no
   * root list is set. A writer reads them as it reads an HTTP method's `securityAlternatives`, so
   * under per-endpoint security the handshake sends only the credentials they pick (UNCONFIRMED).
   */
  securityAlternatives: ReadonlyArray<readonly ISecurityRequirementModel[]>;
}
