import { DocsSearchService } from '@stainlex/writer-kit';

import {
  mcpServerTemplates,
  mcpWorkerTemplates,
} from './constants/mcp-server-templates.constant.js';
import type { IMcpModuleParts } from './interfaces/i-mcp-module-parts.js';
import { McpBundleManifestService } from './services/mcp-bundle-manifest.service.js';
import { McpCallerSettingsService } from './services/mcp-caller-settings.service.js';
import { McpCodeToolFileService } from './services/mcp-code-tool-file.service.js';
import { McpDockerFilesService } from './services/mcp-docker-files.service.js';
import { McpDocsSearchFileService } from './services/mcp-docs-search-file.service.js';
import { McpEndpointToolsFileService } from './services/mcp-endpoint-tools-file.service.js';
import { McpExposureWarningService } from './services/mcp-exposure-warning.service.js';
import { McpInputSchemaService } from './services/mcp-input-schema.service.js';
import { McpInstallLinkService } from './services/mcp-install-link.service.js';
import { McpMethodsFileService } from './services/mcp-methods-file.service.js';
import { McpNamingService } from './services/mcp-naming.service.js';
import { McpPackageFilesService } from './services/mcp-package-files.service.js';
import { McpReadmeService } from './services/mcp-readme.service.js';
import { McpRegistryFileService } from './services/mcp-registry-file.service.js';
import { McpRuntimeFilesService } from './services/mcp-runtime-files.service.js';
import { McpServerFileService } from './services/mcp-server-file.service.js';
import { McpServerWriterService } from './services/mcp-server-writer.service.js';
import { McpToolNamingService } from './services/mcp-tool-naming.service.js';
import { McpWorkerFilesService } from './services/mcp-worker-files.service.js';
import { McpWorkerReadmeService } from './services/mcp-worker-readme.service.js';
import { McpWorkerSettingsService } from './services/mcp-worker-settings.service.js';

/**
 * Builds the service that writes the MCP package's README and the SDK README's MCP section (F31, D197).
 *
 * @returns the README service, with the naming and install-link services it reads.
 */
export function createMcpReadmeService(): McpReadmeService {
  const mcpNamingService = new McpNamingService();
  return new McpReadmeService(new McpInstallLinkService(mcpNamingService), mcpNamingService);
}

/**
 * Wires the services that write the generated MCP server package (F31, D190).
 *
 * @param parts - the SDK's own header service, formatter and naming service, so both packages share them.
 * @returns the writer of the server's files, for the TypeScript writer to append.
 * @remarks
 * A later file service (M9) joins the list here; its place in the list is its place in the output.
 */
export function createMcpServerWriterService(parts: IMcpModuleParts): McpServerWriterService {
  const mcpNamingService = new McpNamingService();
  const mcpCallerSettingsService = new McpCallerSettingsService(
    parts.typeScriptNamingService,
    mcpNamingService,
  );
  const mcpServerFileService = new McpServerFileService(
    parts.typeScriptNamingService,
    mcpNamingService,
    mcpCallerSettingsService,
  );
  const sourceFiles = [
    new McpRuntimeFilesService(mcpServerTemplates, mcpNamingService),
    new McpCodeToolFileService(parts.typeScriptNamingService),
    mcpServerFileService,
    new McpMethodsFileService(parts.resourceLayoutService, parts.typeScriptNamingService),
  ];
  const endpointToolsFileService = new McpEndpointToolsFileService(
    parts.resourceLayoutService,
    parts.typeScriptNamingService,
    new McpToolNamingService(),
    new McpInputSchemaService(),
  );
  const docsSearchFileService = new McpDocsSearchFileService(new DocsSearchService());
  const mcpWorkerSettingsService = new McpWorkerSettingsService(
    parts.typeScriptNamingService,
    mcpCallerSettingsService,
  );
  return new McpServerWriterService(
    [
      new McpPackageFilesService(sourceFiles, mcpNamingService),
      new McpBundleManifestService(mcpNamingService),
      new McpRegistryFileService(mcpNamingService),
      createMcpReadmeService(),
      ...sourceFiles,
      new McpDockerFilesService(),
      docsSearchFileService,
      endpointToolsFileService,
      new McpWorkerFilesService(
        new McpRuntimeFilesService(mcpWorkerTemplates, mcpNamingService),
        docsSearchFileService,
        mcpWorkerSettingsService,
        new McpWorkerReadmeService(mcpWorkerSettingsService, mcpNamingService),
      ),
    ],
    parts.fileHeaderService,
    parts.formatter,
    [
      mcpServerFileService,
      mcpCallerSettingsService,
      new McpExposureWarningService(parts.resourceLayoutService),
      endpointToolsFileService,
      mcpWorkerSettingsService,
    ],
  );
}
