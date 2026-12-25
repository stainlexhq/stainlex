import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import {
  CallToolRequestSchema,
  ErrorCode,
  ListToolsRequestSchema,
  McpError,
  type Tool,
} from '@modelcontextprotocol/sdk/types.js';

/** The tools this server offers, in the order a client lists them. */
const tools: Tool[] = [
  {
    name: 'execute',
    description: 'Runs TypeScript code that calls the API through a ready-made SDK client.',
    inputSchema: {
      type: 'object',
      properties: {
        code: { type: 'string', description: 'The TypeScript code to run.' },
      },
      required: ['code'],
    },
  },
  {
    name: 'search_docs',
    description: 'Searches the API documentation for the methods that fit a task.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'What to look for, in plain words.' },
        language: {
          type: 'string',
          description: 'The language to show examples in, such as "typescript" or "http".',
        },
      },
      required: ['query', 'language'],
    },
    annotations: { readOnlyHint: true },
  },
];

/**
 * Creates the MCP server with its tools. It answers nothing until it is connected to a transport.
 *
 * It uses the MCP SDK's `Server` rather than the simpler `McpServer`, which reports an unknown tool as a tool
 * result instead of the protocol error the MCP specification asks for.
 */
export function createServer(): Server {
  const server = new Server(
    { name: 'stainlex-mcp-server', version: '0.0.0-stainlex' },
    { capabilities: { tools: {} } },
  );

  server.setRequestHandler(ListToolsRequestSchema, () => ({ tools }));

  server.setRequestHandler(CallToolRequestSchema, ({ params: { name } }) => {
    // A wrong tool name is the client's mistake, so it fails the request. A tool that cannot do its work
    // returns a result with `isError` instead, which the model can read and react to.
    if (!tools.some((tool) => tool.name === name)) {
      throw new McpError(ErrorCode.InvalidParams, `Unknown tool: ${name}`);
    }
    return {
      isError: true,
      content: [{ type: 'text', text: `The ${name} tool is not implemented yet.` }],
    };
  });

  return server;
}
