/** One Docker image of a generated MCP server, and a call that shows it works (M9 task 758). */
export interface IMcpImageCase {
  /** Whether the server runs code, and so has Deno in its image. */
  readonly isCodeToolEnabled: boolean;
  /** The number of the user it runs as. */
  readonly user: string;
  /** The tool that is called. */
  readonly tool: string;
  /** What the tool is given. */
  readonly input: Readonly<Record<string, string>>;
  /** What the answer holds. */
  readonly answer: string;
}
