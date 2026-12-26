/** The fields npm reads to publish a package, which the SDK's `package.json` and its MCP server's share. */
export interface INpmPackageFields {
  /** The licence's name. */
  readonly license: string;
  /** How npm publishes the package. */
  readonly publishConfig: INpmPublishConfig;
}

/** How npm publishes a package. */
export interface INpmPublishConfig {
  /** Who may see a new package. */
  readonly access: 'public';
}
