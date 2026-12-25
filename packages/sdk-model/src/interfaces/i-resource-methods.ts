import type { IMcpResourceExposureModel } from './i-mcp-resource-exposure-model.js';
import type { IMethodModel } from './i-method-model.js';
import type { IWebSocketMethodModel } from './i-web-socket-method-model.js';
import type { IWebhookUnwrapMethodModel } from './i-webhook-unwrap-method-model.js';

/**
 * What one resource's configured methods map to (F6, F14, F17): its bound methods, its WebSocket
 * method and its webhook-unwrap methods.
 */
export interface IResourceMethods {
  /** The methods that could be bound, `http` and `alias`, in the config's source order. */
  methods: IMethodModel[];
  /** Its one WebSocket method, or `null` when it declares none or none could be built. */
  webSocketMethod: IWebSocketMethodModel | null;
  /** Its webhook-unwrap methods, in the config's source order; always empty for `$client`. */
  webhookUnwrapMethods: IWebhookUnwrapMethodModel[];
  /** The resource's MCP exposure, which its methods' exposure starts from (F31, M8 task 708). */
  mcp: IMcpResourceExposureModel;
}
