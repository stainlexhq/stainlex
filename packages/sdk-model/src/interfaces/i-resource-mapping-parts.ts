import type { KeyPathService } from '@stainlex/config';

import type { AliasMethodMappingService } from '../services/alias-method-mapping.service.js';
import type { EndpointAccountingService } from '../services/endpoint-accounting.service.js';
import type { McpExposureService } from '../services/mcp-exposure.service.js';
import type { MethodBindingService } from '../services/method-binding.service.js';
import type { MethodConfigReadService } from '../services/method-config-read.service.js';
import type { WebSocketMethodService } from '../services/web-socket-method.service.js';
import type { WebhookUnwrapMethodService } from '../services/webhook-unwrap-method.service.js';

/**
 * The services the resource-mapping service runs.
 *
 * @remarks
 * Grouped because they travel together and the service's constructor would otherwise pass the
 * parameter cap.
 */
export interface IResourceMappingParts {
  /** Writes the key path of a method, for its findings' position. */
  keyPathService: KeyPathService;
  /** Binds each method to its endpoint. */
  methodBindingService: MethodBindingService;
  /** Resolves each method's endpoint. */
  endpointAccountingService: EndpointAccountingService;
  /** Reads each method's declaration and attributes and reports the keys it ignores. */
  methodConfigReadService: MethodConfigReadService;
  /** Maps each alias method onto its target. */
  aliasMethodMappingService: AliasMethodMappingService;
  /** Maps each resource's websocket method (F14). */
  webSocketMethodService: WebSocketMethodService;
  /** Maps each `webhook_unwrap` method (F17). */
  webhookUnwrapMethodService: WebhookUnwrapMethodService;
  /** Resolves each resource's and method's MCP exposure down the tree (F31, M8 task 708). */
  mcpExposureService: McpExposureService;
}
