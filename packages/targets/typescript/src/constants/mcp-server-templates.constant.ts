import { mcpServerPackageDirectory } from '@stainlex/sdk-model';

import type { IMcpTemplateSource } from '../interfaces/i-mcp-template-source.js';

/**
 * The templates every generated MCP server ships. The Cloudflare Worker's live in the same folder and ship only with
 * `generate_cloudflare_worker` (M9 task 759), so they are left out here.
 */
export const mcpServerTemplates: IMcpTemplateSource = {
  templateFolder: 'mcp-server',
  outputDirectory: mcpServerPackageDirectory,
  excludedFolders: ['cloudflare-worker'],
};
