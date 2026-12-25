import type { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';

/**
 * Serves an MCP server to the client that started this process, over stdin and stdout.
 *
 * stdout carries protocol messages only, so write anything else to stderr, with `console.error`.
 *
 * The client leaves by closing stdin. That closes the server, which aborts the signal of every call still running, and
 * the process ends by itself once those calls have stopped what they started.
 */
export async function serveOverStdio(server: Server): Promise<void> {
  server.onerror = (error): void => {
    console.error('MCP connection error:', error);
  };
  process.stdin.once('end', () => {
    server.close().catch((error: unknown) => {
      console.error('MCP connection error:', error);
    });
  });
  await server.connect(new StdioServerTransport());
}
