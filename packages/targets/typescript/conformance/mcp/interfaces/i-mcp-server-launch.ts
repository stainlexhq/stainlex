/** How the generated server is started. */
export interface IMcpServerLaunch {
  /** Node's arguments: the probe, the server's entry point and the scenario's options. */
  args: string[];
  /** The server's environment. */
  environment: Record<string, string>;
}
