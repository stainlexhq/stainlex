import { type ISdkModel, mcpServerPackageDirectory } from '@stainlex/sdk-model';
import { initialSdkVersion, type IOutputFile } from '@stainlex/writer-kit';

import { mcpRegistryLimits } from '../constants/mcp-registry-limits.constant.js';
import type { IMcpRegistryServer } from '../interfaces/i-mcp-registry-server.js';
import type { IMcpServerFileBuilder } from '../interfaces/i-mcp-server-file-builder.js';
import type { IMcpServerFileRequest } from '../interfaces/i-mcp-server-file-request.js';
import type { McpNamingService } from './mcp-naming.service.js';
import { toJson } from './to-json.function.js';
import { toToolText } from './to-tool-text.function.js';

/** The schema `server.json` follows (read 2026-12-26). */
const registrySchemaUrl =
  'https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json';

/** The only npm registry the MCP Registry takes a package from. */
const npmRegistryUrl = 'https://registry.npmjs.org';

/**
 * Writes `packages/mcp-server/server.json`, which `mcp-publisher publish` sends to the official MCP Registry (F31, D199,
 * M9 task 774).
 *
 * @remarks
 * - **When.** Only with a production repository, which is on GitHub: the Registry gives the names that start with
 *   `io.github.<owner>/` to whoever can sign in as that owner. The Registry also asks the npm package for the same name,
 *   as `mcpName` (`McpPackageFilesService`).
 * - **Version.** It stands here twice, the server's and the package's. A release must bump both.
 * - The format and its limits are the Registry's
 *   (`https://github.com/modelcontextprotocol/registry/tree/main/docs/reference/server-json`, read 2026-12-26).
 */
export class McpRegistryFileService implements IMcpServerFileBuilder {
  /**
   * @param mcpNamingService - names the server in the Registry, and lists what a user has to set.
   */
  constructor(private readonly mcpNamingService: McpNamingService) {}

  /** {@inheritDoc IMcpServerFileBuilder.buildFiles} */
  buildFiles({ mcpServer, model }: IMcpServerFileRequest): Promise<readonly IOutputFile[]> {
    const name = this.mcpNamingService.toRegistryName(model);
    const slug = model.typescriptTarget?.repositorySlug ?? null;
    if (name === null || slug === null) {
      return Promise.resolve([]);
    }
    const server: IMcpRegistryServer = {
      $schema: registrySchemaUrl,
      name,
      description: toToolText(
        `The MCP server for the ${model.client.className} API`,
        mcpRegistryLimits.description,
      ),
      repository: {
        url: `https://github.com/${slug}`,
        source: 'github',
        subfolder: mcpServerPackageDirectory,
      },
      version: initialSdkVersion,
      packages: [
        {
          registryType: 'npm',
          registryBaseUrl: npmRegistryUrl,
          identifier: mcpServer.packageName,
          version: initialSdkVersion,
          transport: { type: 'stdio' },
          environmentVariables: this.listVariables(model),
        },
      ],
    };
    return Promise.resolve([
      { path: `${mcpServerPackageDirectory}/server.json`, content: toJson(server) },
    ]);
  }

  /** Lists what a user is asked for, the credentials marked as secret. */
  private listVariables({
    client,
  }: ISdkModel): IMcpRegistryServer['packages'][number]['environmentVariables'] {
    return this.mcpNamingService
      .listSettings(client)
      .map(({ environmentVariable, description, isCredential, isRequired }) => {
        const text = toToolText(description ?? '', mcpRegistryLimits.variableDescription);
        return {
          name: environmentVariable,
          ...(text === '' ? {} : { description: text }),
          isRequired,
          isSecret: isCredential,
        };
      });
  }
}
