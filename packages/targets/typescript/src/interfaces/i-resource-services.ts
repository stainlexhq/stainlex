import type { MethodOwnedTypeService } from '../services/method-owned-type.service.js';
import type { MethodTypeDeclarationService } from '../services/method-type-declaration.service.js';
import type { OptionTransportService } from '../services/option-transport.service.js';
import type { ResourceFileService } from '../services/resource-file.service.js';
import type { ResourceLayoutService } from '../services/resource-layout.service.js';
import type { ResourceMethodService } from '../services/resource-method.service.js';
import type { ResourceNamespaceService } from '../services/resource-namespace.service.js';
import type { ResourceTypeDeclarationService } from '../services/resource-type-declaration.service.js';
import type { WebhookMethodService } from '../services/webhook-method.service.js';
import type { WebSocketFileService } from '../services/web-socket-file.service.js';
import type { TypeScriptSurfacePositionService } from '../services/typescript-surface-position.service.js';

/** The services that write a resource's file, built together around one resource layout. */
export interface IResourceServices {
  /** Lays the resources out. */
  resourceLayoutService: ResourceLayoutService;
  /** Writes each resource's methods. */
  resourceMethodService: ResourceMethodService;
  /** Declares the types a resource holds. */
  resourceTypeDeclarationService: ResourceTypeDeclarationService;
  /** Names and declares a resource's websocket and webhook types. */
  methodOwnedTypeService: MethodOwnedTypeService;
  /** Declares each method's own types, its params types among them. */
  methodTypeDeclarationService: MethodTypeDeclarationService;
  /** Writes a resource's file. */
  resourceFileService: ResourceFileService;
  /** Names the types each resource's file exports, which the index files re-export too. */
  resourceNamespaceService: ResourceNamespaceService;
  /** Writes the surface-positions sidecar (F41, design 3 §10.2). */
  surfacePositionService: TypeScriptSurfacePositionService;
  /** Writes a resource's WebSocket class files, and lists what they cannot be written with. */
  webSocketFileService: WebSocketFileService;
  /** Writes a resource's webhook-unwrap methods, and lists what they cannot be written with. */
  webhookMethodService: WebhookMethodService;
  /**
   * Writes what the client sends on every request: the default headers and the option transports,
   * in the client base and in each method's request.
   */
  optionTransportService: OptionTransportService;
}
