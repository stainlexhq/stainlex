import type { ClientShapeService } from '../services/client-shape.service.js';
import type { EndpointTestFileService } from '../services/endpoint-test-file.service.js';
import type { McpShapeFinderService } from '../services/mcp-shape-finder.service.js';
import type { MethodOwnedTypeService } from '../services/method-owned-type.service.js';
import type { MethodShapeService } from '../services/method-shape.service.js';
import type { MethodTypeDeclarationService } from '../services/method-type-declaration.service.js';
import type { NamingOverrideShapeService } from '../services/naming-override-shape.service.js';
import type { ResourceLayoutService } from '../services/resource-layout.service.js';
import type { ResourceTypeDeclarationService } from '../services/resource-type-declaration.service.js';
import type { TypeDeclarationService } from '../services/type-declaration.service.js';
import type { TypePositionService } from '../services/type-position.service.js';
import type { TypeShapeService } from '../services/type-shape.service.js';
import type { WebhookMethodService } from '../services/webhook-method.service.js';
import type { WebSocketFileService } from '../services/web-socket-file.service.js';

/**
 * The shape listers the unwritable-shape finder runs, one per part of the SDK, and the writers
 * whose rules it shares.
 *
 * @remarks
 * Grouped because they travel together and the finder's constructor would otherwise pass the
 * parameter cap. Each lister lives beside the code that writes the shape it checks.
 */
export interface IUnwritableShapeFinderParts {
  /** Lists what the client cannot be written with. */
  clientShapeService: ClientShapeService;
  /** Lists the written resources and what the layout cannot write. */
  resourceLayoutService: ResourceLayoutService;
  /** Lists what a resource's websocket method cannot be written with (F14). */
  webSocketFileService: WebSocketFileService;
  /** Lists what a resource's webhook-unwrap methods cannot be written with (F17). */
  webhookMethodService: WebhookMethodService;
  /** Writes the tests, and lists the test values it cannot derive by running the same render. */
  endpointTestFileService: EndpointTestFileService;
  /** Lists what a method cannot be written with. */
  methodShapeService: MethodShapeService;
  /** Lists the websocket and webhook types and the models they use (F14, F17). */
  methodOwnedTypeService: MethodOwnedTypeService;
  /** Lists the models a written type uses that TypeScript leaves out. */
  resourceTypeDeclarationService: ResourceTypeDeclarationService;
  /** Says how a response type is declared. */
  typeDeclarationService: TypeDeclarationService;
  /** Reads a params type's fields as the properties its interface declares. */
  methodTypeDeclarationService: MethodTypeDeclarationService;
  /** Lists what a type, an object or a namespace of nested types cannot hold. */
  typeShapeService: TypeShapeService;
  /** Builds the scope each type is written in, which says what a model is written as. */
  typePositionService: TypePositionService;
  /** Lists the TypeScript naming overrides TypeScript refuses (F7). */
  namingOverrideShapeService: NamingOverrideShapeService;
  /** Lists what the generated MCP server cannot be written with (F31, M9 task 760). */
  mcpShapeFinderService: McpShapeFinderService;
}
