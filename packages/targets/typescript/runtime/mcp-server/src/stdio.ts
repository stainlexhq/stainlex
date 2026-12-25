import type { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';

/**
 * Serves an MCP server to the client that started this process, over stdin and stdout.
 *
 * stdout carries protocol messages only, so write anything else to stderr, with `console.error`.
 *
 * The process ends by itself once the client has closed stdin and every request is answered.
 */
export async function serveOverStdio(server: Server): Promise<void> {
  server.onerror = (error): void => {
    console.error('MCP connection error:', error);
  };
  await server.connect(new StdioServerTransport());
}
