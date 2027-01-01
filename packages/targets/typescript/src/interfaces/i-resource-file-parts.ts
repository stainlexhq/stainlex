import type { MethodImportService } from '../services/method-import.service.js';
import type { MethodOwnedTypeService } from '../services/method-owned-type.service.js';
import type { ResourceLayoutService } from '../services/resource-layout.service.js';
import type { PageParamsService } from '../services/page-params.service.js';
import type { ResourceMethodService } from '../services/resource-method.service.js';
import type { ResourceNamespaceService } from '../services/resource-namespace.service.js';
import type { ResourceTypeDeclarationService } from '../services/resource-type-declaration.service.js';
import type { SourceFileRendererService } from '../services/source-file-renderer.service.js';
import type { WebhookMethodService } from '../services/webhook-method.service.js';

/**
 * The services the resource file writer runs.
 *
 * @remarks
 * Grouped because they travel together and the writer's constructor would otherwise pass the
 * parameter cap.
 */
export interface IResourceFileParts {
  /** Says what is written and where, and writes import specifiers. */
  resourceLayoutService: ResourceLayoutService;
  /** Declares the file's models and HTTP method types. */
  resourceTypeDeclarationService: ResourceTypeDeclarationService;
  /** Declares the file's websocket and webhook types (F14, F17). */
  methodOwnedTypeService: MethodOwnedTypeService;
  /** Writes the class's HTTP methods and doc comment. */
  resourceMethodService: ResourceMethodService;
  /** Names the page params the file's params types extend, which it imports (F13). */
  pageParamsService: PageParamsService;
  /** Writes the namespace and the sub-resource assignments the file ends with. */
  resourceNamespaceService: ResourceNamespaceService;
  /** Describes the import statements. */
  sourceFileRendererService: SourceFileRendererService;
  /** Writes the class's webhook-unwrap methods and their import (F17). */
  webhookMethodService: WebhookMethodService;
  /** Imports the runtime helpers the file's HTTP methods call, and the models other files declare. */
  methodImportService: MethodImportService;
}
