import { McpServer, type Transport } from '@modelcontextprotocol/server';
import { serveStdio, StdioServerTransport } from '@modelcontextprotocol/server/stdio';

import { McpAccess } from '../enums/mcp-access.enum.js';
import type { ICliCommandGroup } from '../interfaces/i-cli-command-group.js';
import type { IMcpServeRequest } from '../interfaces/i-mcp-serve-request.js';
import type { IMcpToolDefinition } from '../interfaces/i-mcp-tool-definition.js';
import { McpToolCatalogueService } from './mcp-tool-catalogue.service.js';

/** When an agent should reach for these tools: the first thing a client shows its model. */
const whenToUse =
  'Use these tools to lint, explain, migrate, diff and build a stainless.yml or stainlex.yml project with stainlex.';

/** What each access level means, and the flag that widens it. */
const accessSentences: Readonly<Record<McpAccess, string>> = {
  [McpAccess.read]:
    'Access level: read. These tools write no files and make no network calls. Restart the server with --allow write to serve the tools that write files, or --allow remote to also allow network calls.',
  [McpAccess.write]:
    'Access level: write. These tools can write files and make no network calls. Restart the server with --allow remote to also allow network calls.',
  [McpAccess.remote]:
    'Access level: remote. These tools can write files and make network calls. Restart the server with --allow read or --allow write to narrow them.',
};

/**
 * The MCP side of `stainlex mcp`: the server, its instructions and its transport (M11 design v2 §2.4, §5.3).
 *
 * @remarks
 * The only file that imports the MCP SDK (D216), so a change of SDK major touches nothing else.
 */
export class McpServerService {
  private readonly mcpToolCatalogueService = new McpToolCatalogueService();

  /**
   * The transport a session is served over: the process's own stdin and stdout. While serving, nothing else may write
   * stdout. Specs replace it with an in-memory or a stream pair.
   */
  createTransport(): Transport {
    return new StdioServerTransport();
  }

  /**
   * Creates the server of one connection.
   *
   * @param version - the stainlex version it reports.
   * @param instructions - the text the client gives its model.
   */
  createServer(version: string, instructions: string): McpServer {
    return new McpServer({ name: 'stainlex', version }, { instructions });
  }

  /**
   * Serves one connection until the client closes it, stdin ends or the interrupt is aborted.
   *
   * @param request - the version, the instructions, what to do on close and on an error, and the interrupt.
   * @returns a promise that settles once the connection has ended.
   * @remarks
   * Served through `serveStdio`, which answers both the 2026-07-28 protocol and the older `initialize` handshake;
   * `server.connect` alone refuses a client pinned to 2026-07-28 (task 840).
   */
  async serve(request: IMcpServeRequest): Promise<void> {
    const { interruptSignal } = request;
    const transport = this.createTransport();
    const createServer = (): McpServer => this.createServer(request.version, request.instructions);
    const connection = serveStdio(createServer, { transport, onerror: request.onError });
    const closed = new Promise<void>((resolve) => {
      const closeServer = transport.onclose;
      transport.onclose = (): void => {
        if (!interruptSignal.aborted) {
          request.onClosed();
        }
        closeServer?.();
        resolve();
      };
    });
    const interrupted = new Promise<void>((resolve) => {
      interruptSignal.addEventListener('abort', () => resolve(), { once: true });
      if (interruptSignal.aborted) {
        resolve();
      }
    });
    await Promise.race([closed, interrupted]);
    await connection.close();
  }

  /**
   * The instructions a client gives its model: when to use the tools, one line per enabled toolset, the access level
   * and how to widen both. It names no tool, because the tool list does.
   *
   * @param toolsets - the enabled toolsets.
   * @param tools - the tools they serve at this level.
   * @param access - the `--allow` level.
   */
  renderInstructions(
    toolsets: readonly ICliCommandGroup[],
    tools: readonly IMcpToolDefinition[],
    access: McpAccess,
  ): string {
    const toolsetLines = toolsets.map((toolset) => {
      const paths = toolset.commands.map((entry) => entry.path);
      const toolCount = tools.filter((tool) => paths.includes(tool.commandPath)).length;
      const noun = toolCount === 1 ? 'tool' : 'tools';
      return `- ${this.mcpToolCatalogueService.toToolsetSlug(toolset)}: ${String(toolCount)} ${noun}`;
    });
    return [
      whenToUse,
      '',
      'Enabled toolsets (restart the server with --toolsets all to enable every one):',
      ...toolsetLines,
      '',
      accessSentences[access],
      '',
      "Every result is the command's own --format json document.",
    ].join('\n');
  }
}
