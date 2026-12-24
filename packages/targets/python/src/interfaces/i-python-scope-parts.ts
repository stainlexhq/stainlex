import type { ClientAuthService } from '../services/client-auth.service.js';
import type { ModelFileService } from '../services/model-file.service.js';
import type { PaginationSchemeService } from '../services/pagination-scheme.service.js';
import type { ParamsFileService } from '../services/params-file.service.js';
import type { PythonLayoutService } from '../services/python-layout.service.js';
import type { PythonModelShapeFinder } from '../services/python-model-shape-finder.service.js';
import type { WebhookScopeService } from '../services/webhook-scope.service.js';
import type { ResourceMethodService } from '../services/resource-method.service.js';
import type { TypesModuleService } from '../services/types-module.service.js';

/**
 * The services `PythonUnwritableShapeFinder` is built from: the layout and naming, and the writers
 * it runs, so a shape a writer cannot write is refused by that writer, not by a second list of
 * rules.
 */
export interface IPythonScopeParts {
  /** Lists the resources, methods and models the writer writes. */
  pythonLayoutService: PythonLayoutService;
  /** Maps the written models by name, which a method's response must be one of. */
  modelFileService: ModelFileService;
  /** Refuses the models the writer cannot write, and raises their `Python/NameNotAllowed` Notes. */
  pythonModelShapeFinder: PythonModelShapeFinder;
  /** Writes each method's params module. */
  paramsFileService: ParamsFileService;
  /** Resolves the client's security schemes, which it refuses when it cannot write one. */
  clientAuthService: ClientAuthService;
  /** Writes each resource method. */
  resourceMethodService: ResourceMethodService;
  /**
   * Reads each pagination scheme, so a scheme no observed page covers is refused by the code that
   * would write its page.
   */
  paginationSchemeService: PaginationSchemeService;
  /** Refuses the webhook and WebSocket shapes no observed SDK writes. */
  webhookScopeService: WebhookScopeService;
  /** Checks a resource module's imports, its methods' together (`findImportRefusal`). */
  typesModuleService: TypesModuleService;
}
