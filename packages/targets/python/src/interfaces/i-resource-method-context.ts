import type {
  ArrayFormat,
  ICasingModel,
  IHeaderEntryModel,
  IModelDefinition,
  IStreamingHandlerModel,
} from '@stainlex/sdk-model';

/**
 * What writing one method of a resource class reads besides the method.
 */
export interface IResourceMethodContext {
  /** Every declared model the Python writer writes, by name, so a type finds its module. */
  modelsByName: ReadonlyMap<string, IModelDefinition>;
  /** How the SDK writes an array into a multipart body (`multipart_settings.array_format`). */
  arrayFormat: ArrayFormat;
  /** Whether the method is the async twin's (`async def`, `await`, the async transform). */
  isAsync: boolean;
  /** Whether the client selects credentials per endpoint, so the call carries its method's security (F11 contract 5). */
  isPerEndpointSecurity: boolean;
  /** Whether the client has an idempotency header, which a method that is not a GET takes a key for. */
  hasIdempotencyHeader: boolean;
  /** The SDK model's casing, which names a paginated method's page class as `pagination.py` does. */
  casing: ICasingModel;
  /** The headers the method's resource sends on every request (`default_request_options.headers`). */
  resourceHeaders: readonly IHeaderEntryModel[];
  /** The `types/` package of the method's resource, which its params and response alias modules are in. */
  typesDirectory: readonly string[];
  /** The SDK-wide `streaming.on_event` handlers, which a JSON Lines method's lines are read through. */
  streamingHandlers: readonly IStreamingHandlerModel[];
  /**
   * Whether a method's keyword arguments and params class sort their fields by name
   * (`IPythonTypeScope.sortsRequestFields`, `sortsSchemaProperties`).
   */
  sortsRequestFields: boolean;
}
