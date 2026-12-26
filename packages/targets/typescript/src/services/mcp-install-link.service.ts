import type { IMcpServerModel, ISdkModel } from '@stainlex/sdk-model';
import { requirePackageName } from '@stainlex/writer-kit';

import { typescriptTarget } from '../constants/typescript-target.constant.js';
import type { IMcpLaunchConfig, IVsCodeInstallPayload } from '../interfaces/i-mcp-launch-config.js';
import type { McpNamingService } from './mcp-naming.service.js';
import { toShellWord } from './to-shell-word.function.js';

/** The `https://` page that opens a `vscode:` link, which VS Code documents for a page that allows no other scheme. */
const vsCodeRedirectAddress = 'https://vscode.dev/redirect?url=';

/** The badge the VS Code button shows. */
const vsCodeButtonImage =
  'https://img.shields.io/badge/VS_Code-Install_Server-0098FF?style=flat-square&logo=visualstudiocode&logoColor=white';

/**
 * Percent-encodes a link's part, including the characters `encodeURIComponent` leaves that end a Markdown link.
 *
 * @param part - the text to put in a link.
 * @returns the encoded text.
 */
function encodeLinkPart(part: string): string {
  return encodeURIComponent(part).replaceAll(
    /[!'()*]/gu,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

/**
 * Builds the one-line installs of the generated MCP server for each client: the `mcpServers` JSON, the
 * VS Code link, the `claude mcp add` command, and the button both READMEs show (F31, D197).
 *
 * @remarks
 * Each configuration carries a placeholder for each setting, which the user replaces. Every value is encoded for
 * where it lands: JSON for the config, a percent-encoded JSON object in VS Code's link, a quoted word in the shell
 * command. A link is `https://`, because GitHub and npm take any other scheme out of a README (R67). Cursor
 * documents only `cursor://` links, so it gets the JSON and no button.
 */
export class McpInstallLinkService {
  /**
   * @param mcpNamingService - names the server for each client, and lists what it is told at start.
   */
  constructor(private readonly mcpNamingService: McpNamingService) {}

  /**
   * Builds how a client starts the server from npm.
   *
   * @param mcpServer - the server's options, for its package name.
   * @param model - the SDK model, for the settings.
   * @returns `npx -y <package>` with a placeholder for the variable of each setting.
   */
  buildLaunchConfig(mcpServer: IMcpServerModel, model: ISdkModel): IMcpLaunchConfig {
    const variables = this.mcpNamingService
      .listSettings(model.client)
      .map(({ environmentVariable }) => environmentVariable);
    return {
      command: 'npx',
      args: ['-y', mcpServer.packageName],
      env: Object.fromEntries(variables.map((variable) => [variable, `your-${variable}`])),
    };
  }

  /**
   * Builds the `mcpServers` document that Claude Desktop, Cursor and most clients read.
   *
   * @param mcpServer - the server's options.
   * @param model - the SDK model.
   * @returns the JSON text, indented.
   */
  buildMcpServersJson(mcpServer: IMcpServerModel, model: ISdkModel): string {
    const name = this.mcpNamingService.toServerName(requirePackageName(model, typescriptTarget));
    return JSON.stringify(
      { mcpServers: { [name]: this.buildLaunchConfig(mcpServer, model) } },
      null,
      2,
    );
  }

  /**
   * Builds the link that adds the server to VS Code.
   *
   * @param mcpServer - the server's options.
   * @param model - the SDK model.
   * @returns the `vscode:mcp/install?` link, whose payload is percent-encoded JSON, behind VS Code's own redirect.
   */
  buildVsCodeLink(mcpServer: IMcpServerModel, model: ISdkModel): string {
    const name = this.mcpNamingService.toServerName(requirePackageName(model, typescriptTarget));
    const payload: IVsCodeInstallPayload = {
      name,
      type: 'stdio',
      ...this.buildLaunchConfig(mcpServer, model),
    };
    const link = `vscode:mcp/install?${encodeURIComponent(JSON.stringify(payload))}`;
    return `${vsCodeRedirectAddress}${encodeLinkPart(link)}`;
  }

  /**
   * Builds the command that adds the server to Claude Code.
   *
   * @param mcpServer - the server's options.
   * @param model - the SDK model.
   * @returns `claude mcp add`, named as `McpNamingService.toClaudeName` names it, with the variable of
   *   each setting and the launch command; every word is quoted for the shell.
   */
  buildClaudeCommand(mcpServer: IMcpServerModel, model: ISdkModel): string {
    const { command, args, env } = this.buildLaunchConfig(mcpServer, model);
    const environment = Object.entries(env).flatMap(([name, value]) => [
      '--env',
      toShellWord(`${name}=${value}`),
    ]);
    return [
      'claude mcp add',
      toShellWord(this.mcpNamingService.toClaudeName(mcpServer.packageName)),
      ...environment,
      '--',
      command,
      ...args.map(toShellWord),
    ].join(' ');
  }

  /**
   * Builds the install button.
   *
   * @param mcpServer - the server's options.
   * @param model - the SDK model.
   * @returns Markdown for the VS Code button.
   */
  buildInstallButton(mcpServer: IMcpServerModel, model: ISdkModel): string {
    return `[![Install in VS Code](${vsCodeButtonImage})](${this.buildVsCodeLink(mcpServer, model)})`;
  }
}
