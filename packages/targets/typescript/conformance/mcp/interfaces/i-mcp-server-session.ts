import type { IMcpClient } from './i-mcp-client';

/** A running server and what speaks with it. */
export interface IMcpServerSession {
  /** The server's address; `null` over stdio. */
  url: string | null;
  /** Gives the client, connected on the first call: a scenario of plain HTTP requests needs none. */
  connect(): Promise<IMcpClient>;
  /** Ends the server and gives every line it wrote to stderr. */
  close(): Promise<string[]>;
}
