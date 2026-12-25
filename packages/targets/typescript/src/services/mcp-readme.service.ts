import {
  type IMcpServerModel,
  type ISdkModel,
  mcpServerPackageDirectory,
} from '@stainlex/sdk-model';
import { type IOutputFile } from '@stainlex/writer-kit';

import {
  codeToolDescription,
  docsToolDescription,
  mcpReadmeSectionPlan,
  permissionsStatement,
  publicDeploymentChecklist,
  remoteIntroduction,
} from '../constants/mcp-readme-sections.constant.js';
import { McpReadmeSectionKind } from '../enums/mcp-readme-section-kind.enum.js';
import type { IMcpServerFileBuilder } from '../interfaces/i-mcp-server-file-builder.js';
import type { IMcpServerFileRequest } from '../interfaces/i-mcp-server-file-request.js';
import type { McpInstallLinkService } from './mcp-install-link.service.js';
import type { McpNamingService } from './mcp-naming.service.js';
import { toCodeBlock, toCodeSpan, toMarkdownText } from './to-markdown-text.function.js';
import { toShellWord } from './to-shell-word.function.js';

/**
 * Writes the MCP package's `README.md` for a reader who has never used an MCP server (F31, D197, M9 task 755).
 *
 * @remarks
 * The first section is one line to copy for each client. Every name, header and description that comes from the
 * API is escaped for where it lands: a code span or an escaped cell in Markdown, JSON or a percent-encoded link in
 * the install lines. The sections for the Docker image and the Cloudflare Worker are slots in
 * `mcpReadmeSectionPlan` that write nothing until their tasks (758, 759) do.
 */
export class McpReadmeService implements IMcpServerFileBuilder {
  /**
   * @param mcpInstallLinkService - builds the install lines and buttons.
   * @param mcpNamingService - names the header of each credential option.
   */
  constructor(
    private readonly mcpInstallLinkService: McpInstallLinkService,
    private readonly mcpNamingService: McpNamingService,
  ) {}

  /** {@inheritDoc IMcpServerFileBuilder.buildFiles} */
  buildFiles(request: IMcpServerFileRequest): Promise<readonly IOutputFile[]> {
    const { mcpServer, model } = request;
    const className = toMarkdownText(model.client.className);
    const head = [
      `# ${className} MCP server`,
      this.mcpInstallLinkService.buildInstallButtons(mcpServer, model),
      `The MCP server for the ${className} API: it lets an AI assistant look up the API and call it for you.`,
    ];
    const sections = mcpReadmeSectionPlan
      .map((kind) => this.buildSection(kind, request))
      .filter((section): section is string => section !== null);
    const content = `${[...head, ...sections].join('\n\n')}\n`;
    return Promise.resolve([{ path: `${mcpServerPackageDirectory}/README.md`, content }]);
  }

  /**
   * Writes the SDK README's "MCP Server" section: the two install buttons and a link to the package (task 756).
   *
   * @param mcpServer - the server's options.
   * @param model - the SDK model.
   * @returns the section's Markdown.
   */
  buildSdkReadmeSection(mcpServer: IMcpServerModel, model: ISdkModel): string {
    const packageLink = `https://www.npmjs.com/package/${encodeURIComponent(mcpServer.packageName).replaceAll('(', '%28').replaceAll(')', '%29')}`;
    return [
      '## MCP Server',
      `Use the ${toMarkdownText(model.client.className)} API from an AI assistant with [\`${mcpServer.packageName.replaceAll('`', '')}\`](${packageLink}), its MCP server. One click installs it:`,
      this.mcpInstallLinkService.buildInstallButtons(mcpServer, model),
    ].join('\n\n');
  }

  /** Writes one section; `null` for a slot with no text yet. */
  private buildSection(kind: McpReadmeSectionKind, request: IMcpServerFileRequest): string | null {
    const builders: Record<McpReadmeSectionKind, () => string | null> = {
      [McpReadmeSectionKind.install]: () => this.buildInstall(request),
      [McpReadmeSectionKind.tools]: () => this.buildTools(request),
      [McpReadmeSectionKind.remote]: () => this.buildRemote(request),
      [McpReadmeSectionKind.docker]: () => null,
      [McpReadmeSectionKind.cloudflareWorker]: () => null,
      [McpReadmeSectionKind.publicDeployment]: () =>
        `## Before you make it public\n\n${publicDeploymentChecklist.map((item) => `- [ ] ${item}`).join('\n')}`,
      [McpReadmeSectionKind.permissions]: () => `## Permissions\n\n${permissionsStatement}`,
      [McpReadmeSectionKind.license]: () =>
        `## License\n\n${toMarkdownText(request.model.client.license.name)}`,
    };
    return builders[kind]();
  }

  /** Writes the install section: one copy-paste line per client. */
  private buildInstall({ mcpServer, model }: IMcpServerFileRequest): string {
    const links = this.mcpInstallLinkService;
    return [
      '## Install',
      'Pick your client and copy one line. Each one starts the server from npm, with a placeholder (`your-...`) for every credential: put your own in its place.',
      '### Any client that runs a command',
      toCodeBlock('sh', `npx -y ${toShellWord(mcpServer.packageName)}`),
      '### Clients with an `mcpServers` setting',
      toCodeBlock('json', links.buildMcpServersJson(mcpServer, model)),
      '### Cursor',
      `[Add to Cursor](${links.buildCursorLink(mcpServer, model)})`,
      '### VS Code',
      `[Install in VS Code](${links.buildVsCodeLink(mcpServer, model)})`,
      '### Claude Code',
      toCodeBlock('sh', links.buildClaudeCommand(mcpServer, model)),
    ].join('\n\n');
  }

  /** Writes what the server's tools do, for the tools that are on. */
  private buildTools({ mcpServer }: IMcpServerFileRequest): string | null {
    const tools = [
      ...(mcpServer.isDocsToolEnabled ? [docsToolDescription] : []),
      ...(mcpServer.isCodeToolEnabled ? [codeToolDescription] : []),
    ];
    return tools.length === 0
      ? null
      : `## What it does\n\n${tools.map((tool) => `- ${tool}`).join('\n')}`;
  }

  /** Writes running the server over HTTP, with one header for each credential option. */
  private buildRemote({ mcpServer, model }: IMcpServerFileRequest): string {
    const rows = this.mcpNamingService
      .listCredentialOptions(model.client)
      .map(
        (option) =>
          `| ${toCodeSpan(this.mcpNamingService.toCredentialHeader(model.client, option))} | ${toMarkdownText(option.name)} | ${toCodeSpan(option.environmentVariable)} |`,
      );
    return [
      '## Running it remotely',
      remoteIntroduction,
      toCodeBlock(
        'sh',
        `npx -y ${toShellWord(mcpServer.packageName)} --transport=http --port=3000`,
      ),
      ['| Header | Option | Environment variable |', '| --- | --- | --- |', ...rows].join('\n'),
    ].join('\n\n');
  }
}
