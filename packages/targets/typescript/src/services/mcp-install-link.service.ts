import type { IMcpServerModel, ISdkModel } from '@stainlex/sdk-model';
import { requirePackageName } from '@stainlex/writer-kit';

import { typescriptTarget } from '../constants/typescript-target.constant.js';
import type { IMcpLaunchConfig, IVsCodeInstallPayload } from '../interfaces/i-mcp-launch-config.js';
import type { McpNamingService } from './mcp-naming.service.js';
import { toCanonicalJson } from './to-canonical-json.function.js';
import { toShellWord } from './to-shell-word.function.js';

/** The `cursor://` address Cursor installs an MCP server from. */
const cursorInstallAddress = 'cursor://anysphere.cursor-deeplink/mcp/install';

/** Cursor's own install button, which Cursor documents for exactly this link. */
const cursorButtonImage = 'https://cursor.com/deeplink/mcp-install-dark.svg';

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
 * Builds the one-line installs of the generated MCP server for each client: the `mcpServers` JSON, the Cursor
 * and VS Code links, the `claude mcp add` command, and the two buttons both READMEs show (F31, D197).
 *
 * @remarks
 * A link's configuration carries a placeholder for each credential, which the user replaces after the client
 * adds the server. Every value is encoded for where it lands: JSON for the config, base64 of canonical JSON in
 * Cursor's link, a percent-encoded JSON object in VS Code's, a quoted word in the shell command.
 */
export class McpInstallLinkService {
  /**
   * @param mcpNamingService - names the server for each client, and lists the credential options.
   */
  constructor(private readonly mcpNamingService: McpNamingService) {}

  /**
   * Builds how a client starts the server from npm.
   *
   * @param mcpServer - the server's options, for its package name.
   * @param model - the SDK model, for the credential variables.
   * @returns `npx -y <package>` with a placeholder for each credential variable.
   */
  buildLaunchConfig(mcpServer: IMcpServerModel, model: ISdkModel): IMcpLaunchConfig {
    const variables = this.mcpNamingService.listCredentialVariables(model.client);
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
   * Builds the link that adds the server to Cursor.
   *
   * @param mcpServer - the server's options.
   * @param model - the SDK model.
   * @returns the `cursor://` link: the name, and the launch config as base64 of its canonical JSON.
   */
  buildCursorLink(mcpServer: IMcpServerModel, model: ISdkModel): string {
    const name = this.mcpNamingService.toServerName(requirePackageName(model, typescriptTarget));
    const config = Buffer.from(toCanonicalJson(this.buildLaunchConfig(mcpServer, model))).toString(
      'base64',
    );
    return `${cursorInstallAddress}?name=${encodeLinkPart(name)}&config=${encodeLinkPart(config)}`;
  }

  /**
   * Builds the link that adds the server to VS Code, directly and not through a redirector.
   *
   * @param mcpServer - the server's options.
   * @param model - the SDK model.
   * @returns the `vscode:mcp/install?` link, the payload as percent-encoded JSON.
   */
  buildVsCodeLink(mcpServer: IMcpServerModel, model: ISdkModel): string {
    const name = this.mcpNamingService.toServerName(requirePackageName(model, typescriptTarget));
    const payload: IVsCodeInstallPayload = {
      name,
      type: 'stdio',
      ...this.buildLaunchConfig(mcpServer, model),
    };
    return `vscode:mcp/install?${encodeLinkPart(JSON.stringify(payload))}`;
  }

  /**
   * Builds the command that adds the server to Claude Code.
   *
   * @param mcpServer - the server's options.
   * @param model - the SDK model.
   * @returns `claude mcp add`, named as `McpNamingService.toClaudeName` names it, with each credential variable
   *   and the launch command; every word is quoted for the shell.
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
   * Builds the two install buttons.
   *
   * @param mcpServer - the server's options.
   * @param model - the SDK model.
   * @returns Markdown for the Cursor and VS Code buttons, on one line.
   */
  buildInstallButtons(mcpServer: IMcpServerModel, model: ISdkModel): string {
    const cursor = `[![Add to Cursor](${cursorButtonImage})](${this.buildCursorLink(mcpServer, model)})`;
    const vsCode = `[![Install in VS Code](${vsCodeButtonImage})](${this.buildVsCodeLink(mcpServer, model)})`;
    return `${cursor} ${vsCode}`;
  }
}
