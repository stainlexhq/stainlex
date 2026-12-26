import type { Readable } from 'node:stream';

/** A transport of the MCP SDK, as far as the driver uses it itself: the client does the rest. */
export interface IMcpTransport {
  /** What the server writes to stderr; only the stdio transport has it. */
  stderr?: Readable | null;
}
