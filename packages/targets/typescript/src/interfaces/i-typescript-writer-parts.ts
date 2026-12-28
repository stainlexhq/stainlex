import type { IFormatter, SnippetCheckUnitService } from '@stainlex/writer-kit';

import type { ClientBaseTemplateService } from '../services/client-base-template.service.js';
import type { ClientCoreTestFileService } from '../services/client-core-test-file.service.js';
import type { ClientFileService } from '../services/client-file.service.js';
import type { ClientNamespaceService } from '../services/client-namespace.service.js';
import type { EndpointTestFileService } from '../services/endpoint-test-file.service.js';
import type { FileHeaderService } from '../services/file-header.service.js';
import type { McpCheckCommandService } from '../services/mcp-check-command.service.js';
import type { McpNamingService } from '../services/mcp-naming.service.js';
import type { McpServerWriterService } from '../services/mcp-server-writer.service.js';
import type { MemberExclusionService } from '../services/member-exclusion.service.js';
import type { MultipartFormatFillService } from '../services/multipart-format-fill.service.js';
import type { NamingOverrideService } from '../services/naming-override.service.js';
import type { PaginationFileService } from '../services/pagination-file.service.js';
import type { ResourceFileService } from '../services/resource-file.service.js';
import type { ResourceIndexFileService } from '../services/resource-index-file.service.js';
import type { ResourceLayoutService } from '../services/resource-layout.service.js';
import type { RuntimeFilesService } from '../services/runtime-files.service.js';
import type { SourceFileRendererService } from '../services/source-file-renderer.service.js';
import type { StreamingHandlerFillService } from '../services/streaming-handler-fill.service.js';
import type { TypePositionService } from '../services/type-position.service.js';
import type { TypeScriptPackageFilesService } from '../services/typescript-package-files.service.js';
import type { UnwritableShapeFinderService } from '../services/unwritable-shape-finder.service.js';
import type { WebSocketFileService } from '../services/web-socket-file.service.js';
import type { TypeScriptSurfacePositionService } from '../services/typescript-surface-position.service.js';

/**
 * The services the TypeScript writer runs, one per kind of output file, plus the renderer and the
 * formatter every file passes through.
 *
 * @remarks
 * Grouped because they travel together and the writer's constructor would otherwise pass the
 * parameter cap.
 */
export interface ITypeScriptWriterParts {
  /** Fills the client base template, the top of `src/client.ts` (D71). */
  clientBaseTemplateService: ClientBaseTemplateService;
  /** Builds `tests/index.test.ts` and `tests/buildHeaders.test.ts`, the client-core unit tests. */
  clientCoreTestFileService: ClientCoreTestFileService;
  /** Builds `src/client.ts` and `src/index.ts`. */
  clientFileService: ClientFileService;
  /** Writes the resource statics and the namespace merged with the client class (M2c task 118). */
  clientNamespaceService: ClientNamespaceService;
  /** Builds `tests/api-resources/*.test.ts`. */
  endpointTestFileService: EndpointTestFileService;
  /** Builds `src/pagination.ts`, the page class of each pagination scheme (F13). */
  paginationFileService: PaginationFileService;
  /** Builds each resource's file, the models-only files and `src/resources/top-level.ts`. */
  resourceFileService: ResourceFileService;
  /** Builds `src/resources/index.ts` and the re-export files of resources with sub-resources. */
  resourceIndexFileService: ResourceIndexFileService;
  /** Lists the written resources and where their files go. */
  resourceLayoutService: ResourceLayoutService;
  /** Copies the SDK runtime files and reads the client base template. */
  runtimeFilesService: RuntimeFilesService;
  /** Builds each resource's WebSocket class files (F14). */
  webSocketFileService: WebSocketFileService;
  /** Fills the streaming template, `src/core/streaming.ts`, with the SDK's event handlers. */
  streamingHandlerFillService: StreamingHandlerFillService;
  /** Fills the uploads template, `src/internal/uploads.ts`, with the SDK's multipart array format. */
  multipartFormatFillService: MultipartFormatFillService;
  /** Renders `settings.file_header` above the generated-file line of every file (F34). */
  fileHeaderService: FileHeaderService;
  /** Renders the source model to text. */
  sourceFileRendererService: SourceFileRendererService;
  /** Formats every output file. */
  formatter: IFormatter;
  /** Writes the package files beside the source: `package.json`, the tsconfigs, Jest and scripts. */
  typeScriptPackageFilesService: TypeScriptPackageFilesService;
  /** Writes the MCP server package, `packages/mcp-server/**`, when `mcp_server` is set (F31). */
  mcpServerWriterService: McpServerWriterService;
  /** Lists the commands that check the MCP server's package (F31). */
  mcpCheckCommandService: McpCheckCommandService;
  /** Names the MCP server, and so the bundle its build packs. */
  mcpNamingService: McpNamingService;
  /** Turns every generated snippet into a compile unit for the snippet check (F36, task 717). */
  snippetCheckUnitService: SnippetCheckUnitService;
  /** Lists every shape of the SDK model the writer cannot write yet (design §3C). */
  unwritableShapeFinderService: UnwritableShapeFinderService;
  /** Renames the declared models a TypeScript `type_name` renames, before anything is written. */
  namingOverrideService: NamingOverrideService;
  /** Omits the properties, body fields and union variants excluded from TypeScript. */
  memberExclusionService: MemberExclusionService;
  /** Records the written resource class names a `$shared` model must not be imported beside. */
  typePositionService: TypePositionService;
  /** Writes the surface-positions sidecar (F41, design 3 §10.2). */
  surfacePositionService: TypeScriptSurfacePositionService;
}

/**
 * The writer's parts the module wires from its services, before it adds the formatter, the package
 * files service, the MCP server writer and the snippet check, which need the language profile and the formatter.
 */
export type TypeScriptBaseWriterParts = Omit<
  ITypeScriptWriterParts,
  | 'formatter'
  | 'mcpNamingService'
  | 'mcpCheckCommandService'
  | 'mcpServerWriterService'
  | 'typeScriptPackageFilesService'
  | 'snippetCheckUnitService'
>;
