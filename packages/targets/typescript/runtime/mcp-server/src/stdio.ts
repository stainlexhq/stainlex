import type { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import type { Logger } from 'pino';

/**
 * Serves an MCP server to the client that started this process, over stdin and stdout.
 *
 * stdout carries protocol messages only, so write anything else to stderr, with the logger.
 *
 * The client leaves by closing stdin. That closes the server, which aborts the signal of every call still running, and
 * the process ends by itself once those calls have stopped what they started. A signal does the same. In a container
 * the server can be the first process, which a signal ends only when it listens for it.
 */
export async function serveOverStdio(server: Server, logger: Logger): Promise<void> {
  const logError = (error: unknown): void => {
    // Only its kind: its message can quote what the client sent, which may be a credential.
    logger.error({ kind: error instanceof Error ? error.name : typeof error }, 'MCP connection error');
  };
  server.onerror = logError;
  const stop = (): void => {
    process.stdin.pause();
    server.close().catch(logError);
  };
  process.stdin.once('end', stop);
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, stop);
  }
  await server.connect(new StdioServerTransport());
}
