/** The package managers a generated SDK can use (`options.package_manager`). */
export declare const mcpPackageManagers: readonly string[];

/** The lockfile Yarn's seed installs from, relative to the repository. */
export declare const mcpYarnLockfile: string;

/** Names the caches of npm and Yarn, beside pnpm's store; none when the environment does not name the store. */
export declare function resolvePackageCaches(
  environment: Readonly<Record<string, string | undefined>>,
): Record<string, string>;

/** Builds the acme M0 fixture's SDK with an MCP server, in a directory outside the checkout, and gives its path. */
export declare function buildMcpSdk(
  repositoryRoot: string,
  directory: string,
  packageManager: string,
  onlineEnvironment?: NodeJS.ProcessEnv | null,
): Promise<string>;

/** Bootstraps and builds that SDK with one package manager, online, so that its cache holds what it fetched. */
export declare function seedMcpPackage(
  repositoryRoot: string,
  packageManager: string,
): Promise<void>;
