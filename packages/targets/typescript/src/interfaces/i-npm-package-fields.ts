/** The fields npm reads to publish a package, which the SDK's `package.json` and its MCP server's share. */
export interface INpmPackageFields {
  /** The licence's name. */
  readonly license: string;
  /** Where the package's source is kept; absent when the config names no repository. */
  readonly repository?: IPackageRepository;
  /** How npm publishes the package. */
  readonly publishConfig: INpmPublishConfig;
}

/** How npm publishes a package. */
export interface INpmPublishConfig {
  /** Who may see a new package. */
  readonly access: 'public';
}

/** Where the source of an npm package is kept, in the full form of a `package.json`. */
export interface IPackageRepository {
  /** The version control system. */
  readonly type: 'git';
  /** The repository's address. */
  readonly url: string;
  /** The package's directory in it; absent for the root. */
  readonly directory?: string;
}
