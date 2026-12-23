import type { MethodOwnedTypeService } from '../services/method-owned-type.service.js';
import type { MethodTypeDeclarationService } from '../services/method-type-declaration.service.js';
import type { PageParamsService } from '../services/page-params.service.js';
import type { ResourceNamespaceService } from '../services/resource-namespace.service.js';
import type { ResourceTypeDeclarationService } from '../services/resource-type-declaration.service.js';
import type { TypeScriptSurfacePositionService } from '../services/typescript-surface-position.service.js';

/** The type declaration services `createResourceServices` shares among the resource writers. */
export interface IDeclarationServices {
  /** Declares a resource's models and its methods' own types. */
  resourceTypeDeclarationService: ResourceTypeDeclarationService;
  /** Declares the types a websocket or webhook method owns. */
  methodOwnedTypeService: MethodOwnedTypeService;
  /** Declares each method's own types, its params types among them. */
  methodTypeDeclarationService: MethodTypeDeclarationService;
  /** Finds the page params a paginated method's params type extends (F13). */
  pageParamsService: PageParamsService;
  /** Writes a resource's namespace and names the types its file exports. */
  resourceNamespaceService: ResourceNamespaceService;
  /** Writes the surface-positions sidecar (F41, design 3 §10.2). */
  surfacePositionService: TypeScriptSurfacePositionService;
}
