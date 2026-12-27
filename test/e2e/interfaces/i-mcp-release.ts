/** What a release of an SDK with an MCP server says about where its two npm packages go (F39, R94). */
export interface IMcpRelease {
  /** The SDK's npm name. */
  readonly sdkName: string;
  /** The server's npm name. */
  readonly serverName: string;
  /** The text of the `.npmrc` in the SDK's root. */
  readonly npmrc: string;
  /** The `publishConfig` in the SDK's `package.json`; absent for none. */
  readonly sdkPublishConfig?: Readonly<Record<string, string>> | undefined;
  /** The `publishConfig` in `packages/mcp-server/package.json`, which only a user writes; absent for none. */
  readonly serverPublishConfig?: Readonly<Record<string, string>>;
}
