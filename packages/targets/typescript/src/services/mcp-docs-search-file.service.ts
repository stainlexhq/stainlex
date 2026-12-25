import { mcpServerPackageDirectory } from '@stainlex/sdk-model';
import type { DocsSearchService, IOutputFile } from '@stainlex/writer-kit';

import { typescriptTarget } from '../constants/typescript-target.constant.js';
import type { IMcpServerFileBuilder } from '../interfaces/i-mcp-server-file-builder.js';
import type { IMcpServerFileRequest } from '../interfaces/i-mcp-server-file-request.js';

/**
 * Writes `src/docs-index.json`, the records the generated MCP server's docs search reads: one per method
 * exposed to MCP, projected from SDKJSON (F31, D172, D194).
 */
export class McpDocsSearchFileService implements IMcpServerFileBuilder {
  /**
   * @param docsSearchService - projects SDKJSON onto the records and serialises them.
   */
  constructor(private readonly docsSearchService: DocsSearchService) {}

  /** {@inheritDoc IMcpServerFileBuilder.buildFiles} */
  buildFiles({ model, sdkJson }: IMcpServerFileRequest): Promise<readonly IOutputFile[]> {
    const entries = this.docsSearchService.toMethodEntries(sdkJson, model, typescriptTarget);
    return Promise.resolve([
      {
        path: `${mcpServerPackageDirectory}/src/docs-index.json`,
        content: this.docsSearchService.serializeEntries(entries),
      },
    ]);
  }
}
