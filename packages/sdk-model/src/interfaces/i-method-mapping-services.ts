import type { EndpointShapeService } from '../services/endpoint-shape.service.js';
import type { MethodConfigReadService } from '../services/method-config-read.service.js';
import type { ModelReferenceService } from '../services/model-reference.service.js';
import type { WebSocketMethodService } from '../services/web-socket-method.service.js';
import type { WebhookUnwrapMethodService } from '../services/webhook-unwrap-method.service.js';

/**
 * The services the resource tree, the model declarations and the builder each share one instance
 * of: a method's config reading, a schema URI's resolution and the websocket mapping (F6, F7, F14).
 */
export interface IMethodMappingServices {
  /** Reads an endpoint's parts, its error responses among them (F45). */
  endpointShapeService: EndpointShapeService;
  /** Reads each method's config and reports the keys its variant ignores. */
  methodConfigReadService: MethodConfigReadService;
  /** Turns a model's `openapi_uri`, or a websocket method's schema URI, into a reference. */
  modelReferenceService: ModelReferenceService;
  /** Maps each resource's websocket method and checks the WebSocket dependencies. */
  webSocketMethodService: WebSocketMethodService;
  /** Maps each `webhook_unwrap` method (F17). */
  webhookUnwrapMethodService: WebhookUnwrapMethodService;
}
