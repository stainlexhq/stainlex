/** What the MCP SDK's stdio transport starts. */
export interface IStdioServerParameters {
  /** The program. */
  command: string;
  /** Its arguments. */
  args: string[];
  /** Its environment. */
  env: Record<string, string>;
  /** Where its stderr goes: to the transport's `stderr`. */
  stderr: 'pipe';
}
