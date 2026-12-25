import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import {
  CallToolRequestSchema,
  ErrorCode,
  ListToolsRequestSchema,
  McpError,
  type Tool,
} from '@modelcontextprotocol/sdk/types.js';

import type { DocsSearchTool } from './docs-search-tool';

const executeTool: Tool = {
  name: 'execute',
  description: 'Runs TypeScript code that calls the API through a ready-made SDK client.',
  inputSchema: {
    type: 'object',
    properties: {
      code: { type: 'string', description: 'The TypeScript code to run.' },
    },
    required: ['code'],
  },
};

/**
 * Creates the MCP server with its tools. It answers nothing until it is connected to a transport.
 *
 * It uses the MCP SDK's `Server` rather than the simpler `McpServer`, which reports an unknown tool as a tool
 * result instead of the protocol error the MCP specification asks for.
 */
export function createServer(docsSearchTool: DocsSearchTool): Server {
  const server = new Server(
    { name: 'stainlex-mcp-server', version: '0.0.0-stainlex' },
    { capabilities: { tools: {} } },
  );

  server.setRequestHandler(ListToolsRequestSchema, () => ({
    tools: [executeTool, docsSearchTool.definition],
  }));

  server.setRequestHandler(CallToolRequestSchema, ({ params }) => {
    switch (params.name) {
      case docsSearchTool.definition.name:
        return docsSearchTool.call(params.arguments ?? {});
      case executeTool.name:
        return {
          isError: true,
          content: [{ type: 'text', text: 'The execute tool is not implemented yet.' }],
        };
      default:
        // A wrong tool name is the client's mistake, so it fails the request. A tool that cannot do its work
        // returns a result with `isError` instead, which the model can read and react to.
        throw new McpError(ErrorCode.InvalidParams, `Unknown tool: ${params.name}`);
    }
  });

  return server;
}
