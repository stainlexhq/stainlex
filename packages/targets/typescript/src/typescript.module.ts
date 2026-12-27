import type { ModelNamingService } from '@stainlex/sdk-model';
import { ModelRenameService, SnippetCheckUnitService } from '@stainlex/writer-kit';

import type { IResourceServices } from './interfaces/i-resource-services.js';
import type { ITypeServices } from './interfaces/i-type-services.js';
import type { ITypescriptModule } from './interfaces/i-typescript-module.js';
import type {
  ITypeScriptWriterParts,
  TypeScriptBaseWriterParts,
} from './interfaces/i-typescript-writer-parts.js';
import type { IUnwritableShapeFinderParts } from './interfaces/i-unwritable-shape-finder-parts.js';
import { ClientAuthHeaderService } from './services/client-auth-header.service.js';
import { ClientBaseUrlService } from './services/client-base-url.service.js';
import { ClientBaseTemplateService } from './services/client-base-template.service.js';
import { ClientCoreTestFileService } from './services/client-core-test-file.service.js';
import { ClientClassService } from './services/client-class.service.js';
import { ClientFileService } from './services/client-file.service.js';
import { ClientNamespaceService } from './services/client-namespace.service.js';
import { ClientMemberShapeService } from './services/client-member-shape.service.js';
import { ClientShapeService } from './services/client-shape.service.js';
import type { ComposedTypeService } from './services/composed-type.service.js';
import { CredentialReferenceService } from './services/credential-reference.service.js';
import { FileHeaderService } from './services/file-header.service.js';
import { McpCheckCommandService } from './services/mcp-check-command.service.js';
import { McpNamingService } from './services/mcp-naming.service.js';
import { McpShapeFinderService } from './services/mcp-shape-finder.service.js';
import { MemberExclusionService } from './services/member-exclusion.service.js';
import { ParamsFieldNamingService } from './services/params-field-naming.service.js';
import { MethodShapeService } from './services/method-shape.service.js';
import { NamingOverrideService } from './services/naming-override.service.js';
import { NamingOverrideShapeService } from './services/naming-override-shape.service.js';
import { LiteralTypeService } from './services/literal-type.service.js';
import { NestedTypeDeclarationService } from './services/nested-type-declaration.service.js';
import { OAuthClientCredentialsService } from './services/oauth-client-credentials.service.js';
import { PageFieldService } from './services/page-field.service.js';
import { PageNavigationService } from './services/page-navigation.service.js';
import { PaginationFileService } from './services/pagination-file.service.js';
import { PathParameterShapeService } from './services/path-parameter-shape.service.js';
import { PrettierFormatter } from './services/prettier.formatter.js';
import { RuntimeFilesService } from './services/runtime-files.service.js';
import { MultipartFormatFillService } from './services/multipart-format-fill.service.js';
import { StreamingHandlerFillService } from './services/streaming-handler-fill.service.js';
import { SecuritySchemeShapeService } from './services/security-scheme-shape.service.js';
import { SourceFileRendererService } from './services/source-file-renderer.service.js';
import { TypeScriptExportsMapService } from './services/typescript-exports-map.service.js';
import { TypeScriptNamingService } from './services/typescript-naming.service.js';
import { TypeScriptPackageFilesService } from './services/typescript-package-files.service.js';
import type { TypeShapeService } from './services/type-shape.service.js';
import { TypeScriptApiMdLineService } from './services/typescript-api-md-line.service.js';
import { TypeScriptLanguageProfile } from './services/typescript.language-profile.js';
import { TypeScriptWriter } from './services/typescript.writer.js';
import { UnwritableShapeFinderService } from './services/unwritable-shape-finder.service.js';
import { createConformanceDrivers } from './typescript-conformance.module.js';
import { createMcpReadmeService, createMcpServerWriterService } from './typescript-mcp.module.js';
import { createDeclarationWriter } from './typescript-declaration.module.js';
import { createResourceFileParts, createResourceServices } from './typescript-resource.module.js';
import { createTypeScriptSnippetService } from './typescript-snippet.module.js';
import { createTypeServices } from './typescript-type.module.js';

/**
 * Wires the target-typescript package: constructs its services and hands them to the composition
 * root.
 *
 * @param modelNamingService - the model naming service the writer's TypeScript naming service
 *   wraps, so type names and the names the writer writes never disagree.
 * @returns the TypeScript writer, its formatter, its naming service, its conformance driver and the MCP server's,
 *   which maps names with the writer's own layout and naming services. Every service is stateless
 *   apart from the formatter's cached Prettier configuration and the writer's model memos, so one
 *   instance serves the whole run.
 * @remarks
 * A target writer reads only the SDK model it is given at `write` time (architecture v2, goal 2),
 * and its runtime files and Prettier configuration ship in this package. The model naming service
 * is the composition root's single instance.
 */
export function createTypescriptModule(modelNamingService: ModelNamingService): ITypescriptModule {
  const typeScriptNamingService = new TypeScriptNamingService(modelNamingService);
  const sourceFileRendererService = new SourceFileRendererService();
  const typeServices = createTypeServices(
    typeScriptNamingService,
    new NestedTypeDeclarationService(sourceFileRendererService),
    sourceFileRendererService,
  );
  const prettierFormatter = new PrettierFormatter();
  const writerParts = createWriterParts(
    typeScriptNamingService,
    sourceFileRendererService,
    typeServices,
  );
  const typeScriptLanguageProfile = new TypeScriptLanguageProfile(
    typeScriptNamingService,
    writerParts.resourceLayoutService,
    {
      literalTypeService: new LiteralTypeService(),
      typeScriptApiMdLineService: new TypeScriptApiMdLineService(typeScriptNamingService),
      namingOverrideService: writerParts.namingOverrideService,
      declarationWriter: createDeclarationWriter(typeScriptNamingService, () => typeScriptWriter),
      mcpReadmeService: createMcpReadmeService(),
    },
  );
  const codeSnippetService = createTypeScriptSnippetService(
    typeScriptLanguageProfile,
    typeServices,
  );
  const typeScriptPackageFilesService = new TypeScriptPackageFilesService(
    writerParts.fileHeaderService,
    new TypeScriptExportsMapService(),
  );
  const typeScriptWriter: TypeScriptWriter = new TypeScriptWriter(
    {
      ...writerParts,
      snippetCheckUnitService: new SnippetCheckUnitService(codeSnippetService),
      formatter: prettierFormatter,
      typeScriptPackageFilesService,
      mcpCheckCommandService: new McpCheckCommandService(typeScriptPackageFilesService),
      mcpNamingService: new McpNamingService(),
      mcpServerWriterService: createMcpServerWriterService({
        fileHeaderService: writerParts.fileHeaderService,
        formatter: prettierFormatter,
        resourceLayoutService: writerParts.resourceLayoutService,
        typeScriptNamingService,
      }),
    },
    typeScriptLanguageProfile,
  );
  return {
    typeScriptWriter,
    prettierFormatter,
    typeScriptNamingService,
    ...createConformanceDrivers(typeScriptNamingService, writerParts),
    codeSnippetService,
  };
}

/**
 * Wires every service the writer is built from except its formatter, its package files service and
 * its MCP server's writer and check: the resource services, which it builds around the type services the module
 * has already built.
 *
 * @param typeScriptNamingService - cases the names every writer service uses.
 * @param sourceFileRendererService - renders the declarations every file writer uses.
 * @param typeServices - the type declaration, endpoint test file, type shape and type position
 *   services `createTypeServices` returns.
 * @returns the writer's parts other than the formatter and the package files service, which the
 *   caller supplies.
 */
function createWriterParts(
  typeScriptNamingService: TypeScriptNamingService,
  sourceFileRendererService: SourceFileRendererService,
  typeServices: ITypeServices,
): TypeScriptBaseWriterParts {
  const {
    typeDeclarationService,
    endpointTestFileService,
    typeShapeService,
    typePositionService,
    composedTypeService,
  } = typeServices;
  const resourceServices = createResourceServices(
    typeScriptNamingService,
    sourceFileRendererService,
    typeDeclarationService,
    typePositionService,
  );
  return {
    ...createClientFileParts(
      typeScriptNamingService,
      sourceFileRendererService,
      typeServices,
      resourceServices,
    ),
    endpointTestFileService,
    clientNamespaceService: new ClientNamespaceService(
      sourceFileRendererService,
      typeScriptNamingService,
    ),
    paginationFileService: createPaginationFileService(
      typeScriptNamingService,
      sourceFileRendererService,
    ),
    ...createResourceFileParts(sourceFileRendererService, resourceServices, typePositionService),
    sourceFileRendererService,
    fileHeaderService: new FileHeaderService(),
    unwritableShapeFinderService: createUnwritableShapeFinderService(
      {
        endpointTestFileService,
        resourceLayoutService: resourceServices.resourceLayoutService,
        resourceTypeDeclarationService: resourceServices.resourceTypeDeclarationService,
        methodOwnedTypeService: resourceServices.methodOwnedTypeService,
        methodTypeDeclarationService: resourceServices.methodTypeDeclarationService,
        typeDeclarationService,
        typePositionService,
        webSocketFileService: resourceServices.webSocketFileService,
        webhookMethodService: resourceServices.webhookMethodService,
      },
      typeScriptNamingService,
      typeShapeService,
      composedTypeService,
    ),
    namingOverrideService: new NamingOverrideService(
      typeScriptNamingService,
      new ModelRenameService(),
    ),
    memberExclusionService: new MemberExclusionService(new ParamsFieldNamingService()),
  };
}

/**
 * Wires the auth members writer around one shared credential reference writer, which both it and the
 * OAuth2 client-credentials writer (protocol task 45) use to read a credential from the client.
 *
 * @param typeScriptNamingService - cases the credential members' names.
 * @param sourceFileRendererService - renders the auth members' declarations and doc comments.
 * @returns the client auth header service.
 */
function createClientAuthHeaderService(
  typeScriptNamingService: TypeScriptNamingService,
  sourceFileRendererService: SourceFileRendererService,
): ClientAuthHeaderService {
  const credentialReferenceService = new CredentialReferenceService(typeScriptNamingService);
  return new ClientAuthHeaderService(
    typeScriptNamingService,
    sourceFileRendererService,
    credentialReferenceService,
    new OAuthClientCredentialsService(
      typeScriptNamingService,
      credentialReferenceService,
      sourceFileRendererService,
    ),
  );
}

/**
 * Wires the client file writer around the client class writer, which reads the resource layout and
 * writes each resource's methods on the client, and the client base template's filler around the
 * five writers that fill its slots: the client file, the client class, the base URL, the auth members
 * and the option transports (D71), with the runtime files service that reads the template and renames
 * its placeholders.
 *
 * @param typeScriptNamingService - cases the client's names.
 * @param sourceFileRendererService - renders the client file's declarations and doc comments.
 * @param typeServices - the type declaration service (declares and writes the types the client names)
 * and the test value service (writes the client-core tests' option values).
 * @param resourceServices - the layout, method, type declaration and resource file services.
 * @returns the client file service, the client base template service, the runtime files service, the
 * streaming handler fill service, the multipart format fill service and the client-core test file
 * service.
 */
function createClientFileParts(
  typeScriptNamingService: TypeScriptNamingService,
  sourceFileRendererService: SourceFileRendererService,
  typeServices: Pick<ITypeServices, 'typeDeclarationService' | 'testValueService'>,
  resourceServices: IResourceServices,
): Pick<
  ITypeScriptWriterParts,
  | 'clientCoreTestFileService'
  | 'clientFileService'
  | 'clientBaseTemplateService'
  | 'runtimeFilesService'
  | 'streamingHandlerFillService'
  | 'multipartFormatFillService'
> {
  const {
    resourceLayoutService,
    resourceMethodService,
    resourceFileService,
    optionTransportService,
  } = resourceServices;
  const clientClassService = new ClientClassService(
    typeScriptNamingService,
    typeServices.typeDeclarationService,
    { resourceLayoutService, resourceMethodService, sourceFileRendererService },
  );
  const clientFileService = new ClientFileService(
    typeScriptNamingService,
    clientClassService,
    sourceFileRendererService,
    resourceFileService,
  );
  const runtimeFilesService = new RuntimeFilesService();
  const clientBaseTemplateService = new ClientBaseTemplateService(
    [
      clientFileService,
      clientClassService,
      new ClientBaseUrlService(typeScriptNamingService),
      createClientAuthHeaderService(typeScriptNamingService, sourceFileRendererService),
      optionTransportService,
    ],
    runtimeFilesService,
  );
  return {
    clientCoreTestFileService: new ClientCoreTestFileService(
      clientBaseTemplateService,
      runtimeFilesService,
      typeServices.testValueService,
      typeScriptNamingService,
    ),
    clientFileService,
    clientBaseTemplateService,
    runtimeFilesService,
    streamingHandlerFillService: new StreamingHandlerFillService(
      clientBaseTemplateService,
      new LiteralTypeService(),
    ),
    multipartFormatFillService: new MultipartFormatFillService(clientBaseTemplateService),
  };
}

/**
 * Wires the services that write the page classes (F13) around one shared field-access writer.
 *
 * @param typeScriptNamingService - names the classes and writes property keys.
 * @param sourceFileRendererService - describes the import statements.
 * @returns the pagination file service.
 */
function createPaginationFileService(
  typeScriptNamingService: TypeScriptNamingService,
  sourceFileRendererService: SourceFileRendererService,
): PaginationFileService {
  const pageNavigationService = new PageNavigationService(typeScriptNamingService);
  return new PaginationFileService(
    typeScriptNamingService,
    new PageFieldService(typeScriptNamingService, pageNavigationService),
    pageNavigationService,
    sourceFileRendererService,
  );
}

/**
 * Wires the unwritable-shape finder with a shape lister beside each writer it shares rules with.
 *
 * @param writers - the layout, the resource and method type declarations, the type writer, the type
 *   position service and the WebSocket file writer.
 * @param typeScriptNamingService - cases option and method names as the client class does.
 * @param typeShapeService - lists what a type, an object or a namespace of nested types cannot hold.
 * @param composedTypeService - decides what a composed path parameter is.
 * @returns the finder.
 */
function createUnwritableShapeFinderService(
  writers: Pick<
    IUnwritableShapeFinderParts,
    | 'endpointTestFileService'
    | 'resourceLayoutService'
    | 'resourceTypeDeclarationService'
    | 'methodOwnedTypeService'
    | 'methodTypeDeclarationService'
    | 'typeDeclarationService'
    | 'typePositionService'
    | 'webSocketFileService'
    | 'webhookMethodService'
  >,
  typeScriptNamingService: TypeScriptNamingService,
  typeShapeService: TypeShapeService,
  composedTypeService: ComposedTypeService,
): UnwritableShapeFinderService {
  const { resourceLayoutService, typeDeclarationService } = writers;
  return new UnwritableShapeFinderService({
    ...writers,
    clientShapeService: new ClientShapeService(
      typeScriptNamingService,
      resourceLayoutService,
      new ClientMemberShapeService(typeScriptNamingService, resourceLayoutService),
      new SecuritySchemeShapeService(new CredentialReferenceService(typeScriptNamingService)),
    ),
    methodShapeService: new MethodShapeService(
      typeDeclarationService,
      typeScriptNamingService,
      new PathParameterShapeService(composedTypeService),
    ),
    typeShapeService,
    namingOverrideShapeService: new NamingOverrideShapeService(),
    mcpShapeFinderService: new McpShapeFinderService(resourceLayoutService),
  });
}
