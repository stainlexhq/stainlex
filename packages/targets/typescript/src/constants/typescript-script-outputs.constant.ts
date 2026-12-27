/** The folder of the MCP server package, from the SDK's root. */
const mcpServerRoot = '/packages/mcp-server';

/** The folder of the server's Cloudflare Worker, a package of its own. */
const mcpWorkerRoot = `${mcpServerRoot}/cloudflare-worker`;

/** The lock files of npm, pnpm and Yarn. */
const lockFileNames: readonly string[] = ['package-lock.json', 'pnpm-lock.yaml', 'yarn.lock'];

/**
 * What a TypeScript SDK's own scripts leave in its folder (`ITargetWriter.listScriptOutputs`), the MCP server
 * package's (`packages/mcp-server`) among them.
 *
 * @param mcpBundleFileName - the name of the MCP bundle the server's build packs.
 * @returns the patterns, in the form `isScriptOutput` reads.
 * @remarks
 * `scripts/bootstrap` leaves the installed packages and the package manager's lock file; `scripts/build` and
 * `scripts/build-all` leave `dist`, and, when they stop early, `dist-esm`; `scripts/mock` leaves Prism's log and
 * PID. The MCP server's `build` also fills `publish` and packs a `.mcpb` bundle from two staging folders. The Worker's guide
 * has the user run `npm install` and `wrangler` in its folder, which leave a lock file and `.wrangler`. A folder
 * is named whole only where the scripts themselves delete it whole, or a package manager fills it.
 */
export const listTypeScriptScriptOutputs = (mcpBundleFileName: string): readonly string[] => [
  'node_modules/',
  ...['', mcpServerRoot, mcpWorkerRoot].flatMap((root) =>
    lockFileNames.map((name) => `${root}/${name}`),
  ),
  '/dist/',
  '/dist-esm/',
  '/.prism.log',
  '/.prism.pid',
  `${mcpServerRoot}/dist/`,
  `${mcpServerRoot}/publish/`,
  `${mcpServerRoot}/bundle-staging/`,
  `${mcpServerRoot}/sdk-tarball/`,
  `${mcpServerRoot}/${mcpBundleFileName}`,
  `${mcpWorkerRoot}/.wrangler/`,
];
