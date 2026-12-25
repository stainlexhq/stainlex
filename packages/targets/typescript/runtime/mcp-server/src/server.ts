import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import {
  CallToolRequestSchema,
  ErrorCode,
  ListToolsRequestSchema,
  McpError,
  SetLevelRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import type { Logger } from 'pino';

import { ApiClientSource } from './api-client';
import { requestLimitSeconds, runLimitSeconds } from './code-limits';
import { createCodeTool } from './code-tool';
import { createDocsSearchTool } from './docs-search-tool';
import { readInstructions } from './instructions';
import type { McpTool } from './mcp-tool';
import { configuredPermissions, mcpMethods } from './methods';
import {
  createCallPolicy,
  describeSharedRequests,
  describeUncallableMethods,
  describeUnmatchedPatterns,
  mergePermissions,
} from './methods-resolver';
import type { ServerOptions } from './options';
import { apiName, configuredInstructions, generatedTools } from './server-settings';

/**
 * Loads what every connection shares, such as the documentation, and gives the function that creates the server of one
 * connection.
 *
 * @throws Error when the options leave no tool to offer.
 */
export async function prepareServer(options: ServerOptions, logger: Logger): Promise<() => Server> {
  // The options can take away a tool the server was generated with, and never add one.
  const toolKinds = generatedTools.filter((kind) => options.tools.includes(kind));
  if (toolKinds.length === 0) {
    throw new Error(
      `There is no tool to offer: this server has ${generatedTools.join(' and ') || 'none'}, and --tools or --no-tools leaves that out. Change those options.`,
    );
  }
  const permissions = mergePermissions(configuredPermissions, options.permissions);
  const policy = createCallPolicy(mcpMethods, permissions);
  if (toolKinds.includes('code')) {
    for (const notice of [
      ...describeUnmatchedPatterns(mcpMethods, permissions),
      ...describeSharedRequests(mcpMethods, permissions),
      ...describeUncallableMethods(policy),
    ]) {
      logger.warn(notice);
    }
  }
  const docsSearchTool = toolKinds.includes('docs') ? await createDocsSearchTool(options.docsDir) : undefined;

  const instructions = await readInstructions({
    apiName,
    toolKinds,
    canCallMethods: policy.allowedMethods.length > 0,
    requestLimitSeconds,
    runLimitSeconds,
    configuredInstructions,
    customInstructionsPath: options.customInstructionsPath,
  });

  return () => {
    const clientSource = new ApiClientSource(logger, options.isDebug);
    return createServer(
      [
        ...(toolKinds.includes('code') ? [createCodeTool(policy, clientSource)] : []),
        ...(docsSearchTool === undefined ? [] : [docsSearchTool]),
      ],
      clientSource,
      instructions,
    );
  };
}

/**
 * Creates an MCP server that offers the given tools. It answers nothing until it is connected to a transport.
 *
 * It uses the MCP SDK's `Server` rather than the simpler `McpServer`, which reports an unknown tool as a tool
 * result instead of the protocol error the MCP specification asks for.
 */
function createServer(
  tools: readonly McpTool[],
  clientSource: ApiClientSource,
  instructions: string,
): Server {
  const server = new Server(
    { name: 'stainlex-mcp-server', version: '0.0.0-stainlex' },
    { capabilities: { logging: {}, tools: {} }, instructions },
  );

  server.setRequestHandler(ListToolsRequestSchema, () => ({
    tools: tools.map(({ definition }) => definition),
  }));

  server.setRequestHandler(CallToolRequestSchema, ({ params }, { signal }) => {
    const tool = tools.find(({ definition }) => definition.name === params.name);
    if (tool === undefined) {
      // A wrong tool name is the client's mistake, so it fails the request. A tool that cannot do its work
      // returns a result with `isError` instead, which the model can read and react to.
      throw new McpError(ErrorCode.InvalidParams, `Unknown tool: ${params.name}`);
    }
    return tool.call(params.arguments ?? {}, signal);
  });

  server.setRequestHandler(SetLevelRequestSchema, ({ params }) => {
    clientSource.setLogLevel(params.level);
    return {};
  });

  return server;
}
