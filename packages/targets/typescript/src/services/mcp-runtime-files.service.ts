import { readdir, readFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { initialSdkVersion, type IOutputFile, requirePackageName } from '@stainlex/writer-kit';

import { typescriptTarget } from '../constants/typescript-target.constant.js';
import type { IMcpServerFileBuilder } from '../interfaces/i-mcp-server-file-builder.js';
import type { IMcpTemplateSource } from '../interfaces/i-mcp-template-source.js';
import type { McpNamingService } from './mcp-naming.service.js';
import type { IMcpServerFileRequest } from '../interfaces/i-mcp-server-file-request.js';

/** `runtime/`, resolved the same way from `src/services/` and from `dist/services/`. */
const defaultRuntimeDirectory = fileURLToPath(new URL('../../runtime/', import.meta.url));

/** The server name the templates carry, as a string literal, in place of the server's own. */
const serverNamePlaceholder = "'stainlex-mcp-server'";

/** The version the templates carry, as a string literal, in place of the package's own. */
const serverVersionPlaceholder = "'0.0.0-stainlex'";

/**
 * Copies one set of the MCP server's shipped templates into the SDK, with the server's name and version in
 * place of their placeholders (F31, D190).
 *
 * @remarks
 * A new template ships as soon as it is in the set's folder. A set with an option of its own, such as the
 * Cloudflare Worker's, is a second instance. The templates are written fresh to the pinned
 * Stainless servers' behaviour and file names (`src/index.ts`, `src/stdio.ts`, `src/server.ts`; M9 design
 * appendix E-1, E-4, E-7), never copied from them.
 */
export class McpRuntimeFilesService implements IMcpServerFileBuilder {
  /**
   * @param source - the set's folder, where its files go, and the sub-folders that are another set's.
   * @param mcpNamingService - names the server.
   * @param runtimeDirectory - the runtime tree the folder is in; this package's `runtime/` by default.
   */
  constructor(
    private readonly source: IMcpTemplateSource,
    private readonly mcpNamingService: McpNamingService,
    private readonly runtimeDirectory: string = defaultRuntimeDirectory,
  ) {}

  /**
   * {@inheritDoc IMcpServerFileBuilder.buildFiles}
   *
   * @remarks Sorted by path, so output order never depends on the file system (P3).
   */
  async buildFiles({ model }: IMcpServerFileRequest): Promise<readonly IOutputFile[]> {
    const { templateFolder, outputDirectory, excludedFolders } = this.source;
    const templateDirectory = join(this.runtimeDirectory, templateFolder);
    const serverName = this.mcpNamingService.toServerName(
      requirePackageName(model, typescriptTarget),
    );
    const entries = await readdir(templateDirectory, { recursive: true, withFileTypes: true });
    const paths = entries
      .filter((entry) => entry.isFile())
      .map((entry) =>
        relative(templateDirectory, join(entry.parentPath, entry.name)).split(sep).join('/'),
      )
      .filter((path) => !excludedFolders.some((folder) => path.startsWith(`${folder}/`)))
      .sort();
    return Promise.all(
      paths.map(async (path) => ({
        path: `${outputDirectory}/${path}`,
        content: (await readFile(join(templateDirectory, path), 'utf8'))
          .replaceAll(serverNamePlaceholder, () => JSON.stringify(serverName))
          .replaceAll(serverVersionPlaceholder, () => JSON.stringify(initialSdkVersion)),
      })),
    );
  }
}
