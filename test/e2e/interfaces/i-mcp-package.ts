/** What the suite reads of a published `package.json`. */
export interface IPublishedManifest {
  /** What it depends on, name to range. */
  readonly dependencies: Readonly<Record<string, string>>;
  /** Its version. */
  readonly version: string;
}

/** How an MCPB host starts a bundle's server. */
export interface IBundleStart {
  /** The program. */
  readonly command: string;
  /** Its arguments; the first is the server's entry point. */
  readonly args: readonly string[];
  /** The environment it is given. */
  readonly env: Readonly<Record<string, string>>;
}

/** An API on this machine. */
export interface IFakeApi {
  /** Its base URL. */
  readonly url: string;
  /** Each call it got: method, path and `Authorization`. */
  readonly calls: readonly string[];
  /** Stops it. */
  readonly close: () => Promise<void>;
}
