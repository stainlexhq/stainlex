import { mcpServerPackageDirectory } from '@stainlex/sdk-model';
import type { DocsSearchService, IOutputFile } from '@stainlex/writer-kit';

import { typescriptTarget } from '../constants/typescript-target.constant.js';
import type { IMcpServerFileBuilder } from '../interfaces/i-mcp-server-file-builder.js';
import type { IMcpServerFileRequest } from '../interfaces/i-mcp-server-file-request.js';

/**
 * Writes what the generated MCP server's docs search reads, projected from SDKJSON (F31, D172, D194):
 * `src/docs-index.json`, one record per method exposed to MCP, and `src/readmes/<language>.md`, each language's
 * README.
 *
 * @remarks
 * The server reads these files when it starts, so `McpPackageFilesService` ships them beside `dist/`.
 */
export class McpDocsSearchFileService implements IMcpServerFileBuilder {
  /**
   * @param docsSearchService - projects SDKJSON onto the records and the READMEs, and serialises the records.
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
      ...this.docsSearchService.toReadmeEntries(sdkJson, model).map(({ language, content }) => ({
        path: `${mcpServerPackageDirectory}/src/readmes/${language}.md`,
        content,
      })),
    ]);
  }
}
