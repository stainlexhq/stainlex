import type { MethodTypeDeclarationService } from '../services/method-type-declaration.service.js';
import type { ResourceLayoutService } from '../services/resource-layout.service.js';
import type { ResourceNamespaceService } from '../services/resource-namespace.service.js';
import type { ResourceTypeDeclarationService } from '../services/resource-type-declaration.service.js';
import type { TypePositionService } from '../services/type-position.service.js';

/** The services `TypeScriptSurfacePositionService` reads the written types' names and sides from. */
export interface ISurfacePositionParts {
  /** Lists the written resources, methods and models. */
  resourceLayoutService: ResourceLayoutService;
  /** Names the types each resource file exports. */
  resourceNamespaceService: ResourceNamespaceService;
  /** Names the method types and the file-only ones. */
  resourceTypeDeclarationService: ResourceTypeDeclarationService;
  /** Names a method's params and response types. */
  methodTypeDeclarationService: MethodTypeDeclarationService;
  /** Names each model's Param form. */
  typePositionService: TypePositionService;
}
