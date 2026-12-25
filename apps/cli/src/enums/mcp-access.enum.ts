/**
 * How far `stainlex mcp --allow <level>` lets the agent reach (M11 design v2 §4, D212).
 *
 * @remarks
 * Each level serves the commands and options whose effect ranks at or below the `CommandEffect` of the same name.
 * Below `remote`, `--offline` is forced wherever a command has it. The level is fixed for the connection.
 */
export enum McpAccess {
  /** The default: commands that change nothing but caches, with no network I/O. */
  read = 'read',
  /** Adds commands and options that write files on this machine, still with no network I/O. */
  write = 'write',
  /** Every servable command and option, network I/O included. */
  remote = 'remote',
}
