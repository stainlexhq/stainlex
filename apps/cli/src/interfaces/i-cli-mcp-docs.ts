import type { IMcpCommandAccess } from './i-mcp-command-access.js';

/**
 * What the generated docs say about `stainlex mcp` (M11 task 850).
 */
export interface ICliMcpDocs {
  /** The released stainlex version the install lines pin. */
  readonly version: string;
  /** Every registered command's access, in registry order. */
  readonly accesses: readonly IMcpCommandAccess[];
}
