import { mcpServerPackageDirectory } from '@stainlex/sdk-model';

import type { IMcpTemplateSource } from '../interfaces/i-mcp-template-source.js';

/** Where the Cloudflare Worker is, in the templates and in the server's package. */
const workerFolder = 'cloudflare-worker';

/**
 * The templates every generated MCP server ships. The Cloudflare Worker's live in the same folder and ship only with
 * `generate_cloudflare_worker` (M9 task 759), so they are left out here.
 */
export const mcpServerTemplates: IMcpTemplateSource = {
  templateFolder: 'mcp-server',
  outputDirectory: mcpServerPackageDirectory,
  excludedFolders: [workerFolder],
};

/** The templates of the Cloudflare Worker (M9 task 759). */
export const mcpWorkerTemplates: IMcpTemplateSource = {
  templateFolder: `mcp-server/${workerFolder}`,
  outputDirectory: `${mcpServerPackageDirectory}/${workerFolder}`,
  excludedFolders: [],
};
