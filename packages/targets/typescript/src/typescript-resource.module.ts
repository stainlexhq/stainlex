import type { IResourceServices } from './interfaces/i-resource-services.js';
import type { IResourceMethodParts } from './interfaces/i-resource-method-parts.js';
import type { TypeDeclarationService } from './services/type-declaration.service.js';
import type { TypePositionService } from './services/type-position.service.js';
import { LiteralTypeService } from './services/literal-type.service.js';
import { MethodImportService } from './services/method-import.service.js';
import { MethodOwnedTypeService } from './services/method-owned-type.service.js';
import { OptionTransportService } from './services/option-transport.service.js';
import { ParameterBindingService } from './services/parameter-binding.service.js';
import { RequestEntryService } from './services/request-entry.service.js';
import { ResourceFileService } from './services/resource-file.service.js';
import { ResourceLayoutService } from './services/resource-layout.service.js';
import { ResourceMethodService } from './services/resource-method.service.js';
import { ResourceNamespaceService } from './services/resource-namespace.service.js';
import { PageParamsService } from './services/page-params.service.js';
import { ResourceTypeDeclarationService } from './services/resource-type-declaration.service.js';
import { SecurityRequirementService } from './services/security-requirement.service.js';
import { WebSocketFileService } from './services/web-socket-file.service.js';
import { WebhookMethodService } from './services/webhook-method.service.js';
import type { SourceFileRendererService } from './services/source-file-renderer.service.js';
import type { TypeScriptNamingService } from './services/typescript-naming.service.js';
import { MethodTypeDeclarationService } from './services/method-type-declaration.service.js';
import { StreamingMethodService } from './services/streaming-method.service.js';
import { TypeScriptSurfacePositionService } from './services/typescript-surface-position.service.js';
import type { IDeclarationServices } from './interfaces/i-declaration-services.js';
import type { ITypeScriptWriterParts } from './interfaces/i-typescript-writer-parts.js';
import { ResourceIndexFileService } from './services/resource-index-file.service.js';

/**
 * Wires the services that write a resource's file: the layout, the method writer, the type
 * declarations and the file writer.
 *
 * @param typeScriptNamingService - cases method and file names.
 * @param sourceFileRendererService - renders the file's declarations.
 * @param typeDeclarationService - declares and writes the types.
 * @param typePositionService - builds the scope each type is written in.
 * @returns the layout, the method, the type declaration, the resource file, the WebSocket file and
 *   the option transport services.
 */
export function createResourceServices(
  typeScriptNamingService: TypeScriptNamingService,
  sourceFileRendererService: SourceFileRendererService,
  typeDeclarationService: TypeDeclarationService,
  typePositionService: TypePositionService,
): IResourceServices {
  const resourceLayoutService = new ResourceLayoutService(typeScriptNamingService);
  const { resourceMethodService, optionTransportService, securityRequirementService } =
    createMethodWriters(
      typeScriptNamingService,
      sourceFileRendererService,
      typeDeclarationService,
      typePositionService,
    );
  const declarationServices = createDeclarationServices(
    resourceLayoutService,
    typeDeclarationService,
    typePositionService,
    typeScriptNamingService,
  );
  const { resourceTypeDeclarationService, methodOwnedTypeService, resourceNamespaceService } =
    declarationServices;
  const webhookMethodService = new WebhookMethodService(
    typeScriptNamingService,
    sourceFileRendererService,
    methodOwnedTypeService,
  );
  return {
    resourceLayoutService,
    resourceMethodService,
    webhookMethodService,
    ...declarationServices,
    resourceFileService: new ResourceFileService({
      resourceLayoutService,
      resourceTypeDeclarationService,
      methodOwnedTypeService,
      resourceMethodService,
      resourceNamespaceService,
      pageParamsService: declarationServices.pageParamsService,
      sourceFileRendererService,
      webhookMethodService,
      methodImportService: new MethodImportService(
        sourceFileRendererService,
        resourceLayoutService,
        typePositionService,
      ),
    }),
    webSocketFileService: new WebSocketFileService({
      resourceLayoutService,
      typeScriptNamingService,
      sourceFileRendererService,
      methodOwnedTypeService,
      securityRequirementService,
    }),
    optionTransportService,
  };
}

/**
 * Wires the HTTP method writer with the services it hands each method to, the option transport
 * writer it shares with the client base (F10), and the security requirement writer it shares with
 * the WebSocket class writer (F11, F14).
 *
 * @param typeScriptNamingService - cases method, argument and option names.
 * @param sourceFileRendererService - writes each method's doc comment.
 * @param typeDeclarationService - writes argument and response types.
 * @param typePositionService - builds the scope each type is written in.
 * @returns the resource method, option transport and security requirement services.
 */
function createMethodWriters(
  typeScriptNamingService: TypeScriptNamingService,
  sourceFileRendererService: SourceFileRendererService,
  typeDeclarationService: TypeDeclarationService,
  typePositionService: TypePositionService,
): Pick<IResourceServices, 'resourceMethodService' | 'optionTransportService'> &
  Pick<IResourceMethodParts, 'securityRequirementService'> {
  const optionTransportService = new OptionTransportService(typeScriptNamingService);
  const securityRequirementService = new SecurityRequirementService(typeScriptNamingService);
  const resourceMethodService = new ResourceMethodService({
    typeScriptNamingService,
    typeDeclarationService,
    typePositionService,
    sourceFileRendererService,
    requestEntryService: new RequestEntryService(
      typeScriptNamingService,
      typeDeclarationService,
      optionTransportService,
      new ParameterBindingService(typeScriptNamingService, optionTransportService),
    ),
    literalTypeService: new LiteralTypeService(),
    securityRequirementService,
    streamingMethodService: new StreamingMethodService(
      typeDeclarationService,
      typeScriptNamingService,
    ),
    optionTransportService,
  });
  return { resourceMethodService, optionTransportService, securityRequirementService };
}

/**
 * Wires the services that declare a file's types: the resource's, with each method's own types
 * (response, stream event and split params, F14), the types a websocket or webhook method owns,
 * and the namespace that re-exports a resource's types and sub-resources.
 *
 * @param resourceLayoutService - lists the models TypeScript writes.
 * @param typeDeclarationService - declares and writes each type.
 * @param typePositionService - builds each type's scope and lists the models a type uses.
 * @param typeScriptNamingService - names page aliases, websocket types and split params keys.
 * @returns the resource type declaration, method-owned type, method type declaration and resource
 *   namespace services, and the surface-positions sidecar writer that reads their names.
 */
function createDeclarationServices(
  resourceLayoutService: ResourceLayoutService,
  typeDeclarationService: TypeDeclarationService,
  typePositionService: TypePositionService,
  typeScriptNamingService: TypeScriptNamingService,
): IDeclarationServices {
  const methodTypeDeclarationService = new MethodTypeDeclarationService(
    typeDeclarationService,
    typePositionService,
    typeScriptNamingService,
  );
  const pageParamsService = new PageParamsService(typeScriptNamingService);
  const resourceTypeDeclarationService = new ResourceTypeDeclarationService({
    resourceLayoutService,
    typeDeclarationService,
    typePositionService,
    typeScriptNamingService,
    methodTypeDeclarationService,
    pageParamsService,
  });
  const methodOwnedTypeService = new MethodOwnedTypeService(
    resourceTypeDeclarationService,
    typeDeclarationService,
    typePositionService,
    typeScriptNamingService,
  );
  const resourceNamespaceService = new ResourceNamespaceService(
    resourceLayoutService,
    resourceTypeDeclarationService,
    methodOwnedTypeService,
    typePositionService,
  );
  return {
    resourceTypeDeclarationService,
    methodTypeDeclarationService,
    methodOwnedTypeService,
    pageParamsService,
    resourceNamespaceService,
    surfacePositionService: new TypeScriptSurfacePositionService({
      resourceLayoutService,
      resourceNamespaceService,
      resourceTypeDeclarationService,
      methodTypeDeclarationService,
      typePositionService,
    }),
  };
}

/**
 * Wires the writers of the resource files and of the resource index beside the layout they share.
 *
 * @param sourceFileRendererService - renders the index file's declarations.
 * @param resourceServices - the layout, method, type declaration and resource file services.
 * @param typePositionService - builds the scope each type is written in; the writer records the
 *   written resource class names in it.
 * @returns the resource file, resource index file, resource layout and WebSocket file services, the
 *   surface-positions sidecar writer and the type position service.
 */
export function createResourceFileParts(
  sourceFileRendererService: SourceFileRendererService,
  resourceServices: IResourceServices,
  typePositionService: TypePositionService,
): Pick<
  ITypeScriptWriterParts,
  | 'resourceFileService'
  | 'resourceIndexFileService'
  | 'resourceLayoutService'
  | 'webSocketFileService'
  | 'surfacePositionService'
  | 'typePositionService'
> {
  const { resourceLayoutService, resourceFileService, webSocketFileService } = resourceServices;
  return {
    resourceFileService,
    webSocketFileService,
    resourceIndexFileService: new ResourceIndexFileService({
      resourceLayoutService,
      resourceTypeDeclarationService: resourceServices.resourceTypeDeclarationService,
      sourceFileRendererService,
      resourceNamespaceService: resourceServices.resourceNamespaceService,
    }),
    resourceLayoutService,
    surfacePositionService: resourceServices.surfacePositionService,
    typePositionService,
  };
}
