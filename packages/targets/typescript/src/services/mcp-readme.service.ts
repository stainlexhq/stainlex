import {
  type IMcpServerModel,
  type ISdkModel,
  mcpServerPackageDirectory,
} from '@stainlex/sdk-model';
import { type IOutputFile, requirePackageName } from '@stainlex/writer-kit';

import {
  authorizationFlowStatement,
  bundleDenoStatement,
  bundleStatement,
  callerCredentialsStatement,
  codeRunsStatement,
  codeToolDescription,
  describeSettingsHeaders,
  docsToolDescription,
  endpointToolsLimitStatement,
  endpointToolsStatement,
  examplePublicUrlOption,
  mcpReadmeSectionPlan,
  oauthResourceStatement,
  permissionsStatement,
  publicDeploymentChecklist,
  remoteFlagsStatement,
  remoteIntroduction,
  unsignedCallerStatement,
  workerStatement,
} from '../constants/mcp-readme-sections.constant.js';
import { typescriptTarget } from '../constants/typescript-target.constant.js';
import { McpReadmeSectionKind } from '../enums/mcp-readme-section-kind.enum.js';
import type { IMcpServerFileBuilder } from '../interfaces/i-mcp-server-file-builder.js';
import type { IMcpServerFileRequest } from '../interfaces/i-mcp-server-file-request.js';
import { buildDockerReadmeSection } from './build-docker-readme-section.function.js';
import type { McpInstallLinkService } from './mcp-install-link.service.js';
import type { McpNamingService } from './mcp-naming.service.js';
import { toCodeBlock, toCodeSpan, toMarkdownText } from './to-markdown-text.function.js';
import { toShellWord } from './to-shell-word.function.js';

/**
 * Writes the MCP package's `README.md` for a reader who has never used an MCP server (F31, D197, M9 task 755).
 *
 * @remarks
 * The first section is one text to copy for each client. Every name, header and description that comes from the
 * API is escaped for where it lands: a code span or an escaped cell in Markdown, JSON or a percent-encoded link in
 * the install lines.
 */
export class McpReadmeService implements IMcpServerFileBuilder {
  /**
   * @param mcpInstallLinkService - builds the install lines and the button.
   * @param mcpNamingService - names the server, and the header of each credential option.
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
      this.mcpInstallLinkService.buildInstallButton(mcpServer, model),
      `The MCP server for the ${className} API: it lets an AI assistant look up the API and call it for you.`,
    ];
    const sections = mcpReadmeSectionPlan
      .map((kind) => this.buildSection(kind, request))
      .filter((section): section is string => section !== null);
    const content = `${[...head, ...sections].join('\n\n')}\n`;
    return Promise.resolve([{ path: `${mcpServerPackageDirectory}/README.md`, content }]);
  }

  /**
   * Writes the SDK README's "MCP Server" section: the install button and a link to the package (task 756).
   *
   * @param mcpServer - the server's options.
   * @param model - the SDK model.
   * @returns the section's Markdown.
   */
  buildSdkReadmeSection(mcpServer: IMcpServerModel, model: ISdkModel): string {
    const packageLink = `https://www.npmjs.com/package/${encodeURIComponent(mcpServer.packageName).replaceAll('(', '%28').replaceAll(')', '%29')}`;
    return [
      '## MCP Server',
      `Use the ${toMarkdownText(model.client.className)} API from an AI assistant with [\`${mcpServer.packageName.replaceAll('`', '')}\`](${packageLink}), its MCP server. The package's page has the setup for each client, and one click adds it to VS Code:`,
      this.mcpInstallLinkService.buildInstallButton(mcpServer, model),
    ].join('\n\n');
  }

  /** Writes one section; `null` for a slot with no text yet. */
  private buildSection(kind: McpReadmeSectionKind, request: IMcpServerFileRequest): string | null {
    const builders: Record<McpReadmeSectionKind, () => string | null> = {
      [McpReadmeSectionKind.install]: () => this.buildInstall(request),
      [McpReadmeSectionKind.tools]: () => this.buildTools(request),
      [McpReadmeSectionKind.remote]: () => this.buildRemote(request),
      [McpReadmeSectionKind.docker]: () =>
        buildDockerReadmeSection(
          request.mcpServer.docker,
          this.mcpNamingService.listSettings(request.model.client),
        ),
      [McpReadmeSectionKind.cloudflareWorker]: () =>
        request.mcpServer.isCloudflareWorkerGenerated ? workerStatement : null,
      [McpReadmeSectionKind.publicDeployment]: () =>
        request.mcpServer.oauthAuthorizationFlow !== null
          ? null
          : `## Before you make it public\n\n${publicDeploymentChecklist.map((item) => `- [ ] ${item}`).join('\n')}`,
      [McpReadmeSectionKind.permissions]: () => `## Permissions\n\n${permissionsStatement}`,
      [McpReadmeSectionKind.license]: () =>
        `## License\n\n${toMarkdownText(request.model.client.license.name)}`,
    };
    return builders[kind]();
  }

  /** Writes the install section: one text to copy per client. */
  private buildInstall({ mcpServer, model }: IMcpServerFileRequest): string {
    const links = this.mcpInstallLinkService;
    const variables = Object.keys(links.buildLaunchConfig(mcpServer, model).env).map(toCodeSpan);
    return [
      '## Install',
      `Pick your client. Each way starts the server from npm.${variables.length === 0 ? '' : ' Put your own value in place of each placeholder (`your-...`).'}`,
      '### Clients with an `mcpServers` setting',
      'Cursor (`~/.cursor/mcp.json`), Claude Desktop (`claude_desktop_config.json`) and most others:',
      toCodeBlock('json', links.buildMcpServersJson(mcpServer, model)),
      '### VS Code',
      `[Install in VS Code](${links.buildVsCodeLink(mcpServer, model)})`,
      '### Claude Code',
      toCodeBlock('sh', links.buildClaudeCommand(mcpServer, model)),
      '### Any client that runs a command',
      ...(variables.length === 0
        ? []
        : [`Set these in the environment of the server: ${variables.join(', ')}.`]),
      toCodeBlock('sh', `npx -y ${toShellWord(mcpServer.packageName)}`),
      '### Hosts that install MCP bundles',
      `The build also packs the server as an MCP bundle, \`${this.mcpNamingService.toServerName(requirePackageName(model, typescriptTarget))}.mcpb\`. ${bundleStatement}${mcpServer.isCodeToolEnabled ? ` ${bundleDenoStatement}` : ''}`,
    ].join('\n\n');
  }

  /** Writes what the server's tools do, for the tools that are on, and how to get one for each method. */
  private buildTools({ mcpServer }: IMcpServerFileRequest): string {
    const tools = [
      ...(mcpServer.isDocsToolEnabled ? [docsToolDescription] : []),
      ...(mcpServer.isCodeToolEnabled ? [codeToolDescription] : []),
    ];
    return [
      '## What it does',
      ...(tools.length === 0 ? [] : [tools.map((tool) => `- ${tool}`).join('\n')]),
      endpointToolsStatement,
      ...(mcpServer.isCodeToolEnabled ? [endpointToolsLimitStatement] : []),
    ].join('\n\n');
  }

  /** Writes running the server over HTTP, with one header for each credential option. */
  private buildRemote({ mcpServer, model }: IMcpServerFileRequest): string {
    const rows = this.mcpNamingService
      .listCredentialOptions(model.client)
      .map(
        (option) =>
          `| ${toCodeSpan(this.mcpNamingService.toCredentialHeader(model.client, option))} | ${toMarkdownText(option.name)} | ${toCodeSpan(option.environmentVariable)} |`,
      );
    if (mcpServer.oauthAuthorizationFlow !== null) {
      return `## Running it remotely\n\n${authorizationFlowStatement}`;
    }
    const isSignInDescribed = mcpServer.oauthResourceMetadata !== null;
    const callers = isSignInDescribed ? oauthResourceStatement : unsignedCallerStatement;
    return [
      '## Running it remotely',
      remoteIntroduction,
      toCodeBlock(
        'sh',
        `npx -y ${toShellWord(mcpServer.packageName)} --transport=http --port=3000${isSignInDescribed ? ` ${examplePublicUrlOption}` : ''}`,
      ),
      ...(rows.length === 0
        ? []
        : [
            `${callerCredentialsStatement} ${callers}`,
            ['| Header | Option | Environment variable |', '| --- | --- | --- |', ...rows].join(
              '\n',
            ),
          ]),
      describeSettingsHeaders(this.mcpNamingService.settingsHeaders),
      remoteFlagsStatement,
      ...(mcpServer.isCodeToolEnabled ? [codeRunsStatement] : []),
    ].join('\n\n');
  }
}
