import type {
  ArrayFormat,
  ICasingModel,
  IModelDefinition,
  IStreamingHandlerModel,
} from '@stainlex/sdk-model';

/**
 * What a method's scope check reads besides the method. Unconfirmed name.
 */
export interface IMethodScopeContext {
  /** The models the writer writes, by name, which a method's response must be one of. */
  modelsByName: ReadonlyMap<string, IModelDefinition>;
  /** The SDK's multipart array format, which a method's upload is written with. */
  arrayFormat: ArrayFormat;
  /** Whether the client selects credentials per endpoint, which a method's call carries the security of. */
  isPerEndpointSecurity: boolean;
  /** Whether the client has an idempotency header, which a method that is not a GET takes a key for. */
  hasIdempotencyHeader: boolean;
  /** The SDK model's casing, which names a paginated method's page class as `pagination.py` does. */
  casing: ICasingModel;
  /** The SDK-wide `streaming.on_event` handlers, which a JSON Lines method's lines are read through. */
  streamingHandlers: readonly IStreamingHandlerModel[];
  /**
   * Whether a method's keyword arguments and params class sort their fields by name
   * (`IPythonTypeScope.sortsRequestFields`, `sortsSchemaProperties`).
   */
  sortsRequestFields: boolean;
}
