import type { IOutputFile } from '@stainlex/writer-kit';

import { mcpWorkerTemplates } from '../constants/mcp-server-templates.constant.js';
import {
  mcpWorkerCompilerOptions,
  mcpWorkerGitignore,
  mcpWorkerKvIdPlaceholder,
  mcpWorkerPackage,
  mcpWorkerRuntime,
} from '../constants/mcp-worker-project.constant.js';
import type { IMcpServerFileBuilder } from '../interfaces/i-mcp-server-file-builder.js';
import type { IMcpServerFileRequest } from '../interfaces/i-mcp-server-file-request.js';
import type { McpWorkerReadmeService } from './mcp-worker-readme.service.js';
import type { McpWorkerSettingsService } from './mcp-worker-settings.service.js';
import { toJson } from './to-json.function.js';

/** The folder of the READMEs that the docs search reads, in the server's package. */
const readmePattern = /\/src\/readmes\/([^/]+)\.md$/u;

/**
 * Writes the Cloudflare Worker of the generated MCP server, `packages/mcp-server/cloudflare-worker`, when
 * `generate_cloudflare_worker` is set (F31, D196, D197, M9 tasks 759 and 772).
 *
 * @remarks
 * - The Worker is bundled with the server's own sources, so a rule of the server has one place. What it imports of them
 *   uses nothing that only Node has.
 * - `src/index.ts` holds what the config and the SDK decide: the fields of the sign-in page (`clientProperties`, the
 *   name Stainless gives them, `targets/mcp.md` [REM]), the authorization flow, and the documentation. It also imports
 *   the files that the server on Node reads when it starts.
 * - It has no tool that runs code, because a Worker cannot start a program. It has one for each method instead (D199).
 * - The user creates the KV namespace and puts its id into `wrangler.jsonc`; nothing here names an account.
 */
export class McpWorkerFilesService implements IMcpServerFileBuilder {
  /**
   * @param templates - copies the Worker's own templates.
   * @param docsFiles - builds the docs index and the READMEs, whose names the entry imports.
   * @param mcpWorkerSettingsService - decides how a user signs in.
   * @param mcpWorkerReadmeService - writes the steps to deploy it.
   */
  constructor(
    private readonly templates: IMcpServerFileBuilder,
    private readonly docsFiles: IMcpServerFileBuilder,
    private readonly mcpWorkerSettingsService: McpWorkerSettingsService,
    private readonly mcpWorkerReadmeService: McpWorkerReadmeService,
  ) {}

  /** {@inheritDoc IMcpServerFileBuilder.buildFiles} */
  async buildFiles(request: IMcpServerFileRequest): Promise<readonly IOutputFile[]> {
    const { mcpServer } = request;
    if (!mcpServer.isCloudflareWorkerGenerated) {
      return [];
    }
    const name = this.toWorkerName(mcpServer.packageName);
    const wrangler = {
      $schema: 'node_modules/wrangler/config-schema.json',
      name,
      ...mcpWorkerRuntime,
      kv_namespaces: [{ binding: 'OAUTH_KV', id: mcpWorkerKvIdPlaceholder }],
    };
    const tsconfig = { include: ['src'], compilerOptions: mcpWorkerCompilerOptions };
    const files = [
      { path: '.gitignore', content: mcpWorkerGitignore },
      { path: 'package.json', content: toJson({ name, ...mcpWorkerPackage }) },
      { path: 'tsconfig.json', content: toJson(tsconfig) },
      { path: 'wrangler.jsonc', content: toJson(wrangler) },
      { path: 'README.md', content: this.mcpWorkerReadmeService.buildReadme(request) },
      { path: 'src/index.ts', content: await this.buildEntry(request) },
    ].map(({ path, content }) => ({
      path: `${mcpWorkerTemplates.outputDirectory}/${path}`,
      content,
    }));
    return [...files, ...(await this.templates.buildFiles(request))];
  }

  /** Names the Worker as Cloudflare allows: lower-case letters, digits and single dashes, 63 characters at most. */
  private toWorkerName(packageName: string): string {
    return packageName
      .toLowerCase()
      .split(/[^a-z0-9]+/u)
      .filter((word) => word !== '')
      .join('-')
      .slice(0, 63)
      .replace(/-$/u, '');
  }

  /** Writes the Worker's entry: what it was generated with, and the server's data. */
  private async buildEntry(request: IMcpServerFileRequest): Promise<string> {
    const { mcpServer, model } = request;
    const settings = this.mcpWorkerSettingsService;
    const authorizationFlow = settings.findAuthorizationFlow(mcpServer, model);
    const clientProperties = authorizationFlow === null ? settings.listClientProperties(model) : [];
    const languages = (await this.docsFiles.buildFiles(request)).flatMap(
      ({ path }) => readmePattern.exec(path)?.[1] ?? [],
    );
    const readmeImports = languages.map(
      (language, index) =>
        `import readme${String(index)} from ${JSON.stringify(`../../src/readmes/${language}.md`)};\n`,
    );
    const readmes = languages.map(
      (language, index) =>
        `{ language: ${JSON.stringify(language)}, content: readme${String(index)} }`,
    );
    return `import manifest from '../../package.json';
import type { MethodEntry } from '../../src/docs-search';
import docsIndex from '../../src/docs-index.json';
import type { EndpointToolFile } from '../../src/endpoint-tools';
import endpointTools from '../../src/endpoint-tools.json';
${readmeImports.join('')}import { createWorker } from './app';
import type { ServerConfig } from './types';

const serverConfig: ServerConfig = {
  version: (manifest as { version: string }).version,
  clientProperties: ${JSON.stringify(clientProperties)},
  authorizationFlow: ${JSON.stringify(authorizationFlow)},
  methods: docsIndex as readonly MethodEntry[],
  readmes: [${readmes.join(', ')}],
  endpointTools: endpointTools as EndpointToolFile,
};

export default createWorker(serverConfig);
`;
  }
}
