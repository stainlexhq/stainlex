/** How a client starts the MCP server: the shape every client's configuration takes for a local server. */
export interface IMcpLaunchConfig {
  /** The program, `npx`. */
  command: string;
  /** Its arguments: `-y` and the package. */
  args: readonly string[];
  /** The variables of the server's settings, each with a placeholder the user replaces. */
  env: Readonly<Record<string, string>>;
}

/** What VS Code's install link carries: the launch config, named and typed. */
export interface IVsCodeInstallPayload extends IMcpLaunchConfig {
  /** The server's name in the client. */
  name: string;
  /** VS Code's name for a server it starts itself. */
  type: 'stdio';
}
