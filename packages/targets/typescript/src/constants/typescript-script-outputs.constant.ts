/**
 * What a TypeScript SDK's own scripts leave in its folder (`ITargetWriter.listScriptOutputs`), the MCP server
 * package's (`packages/mcp-server`) among them.
 *
 * @remarks
 * `scripts/bootstrap` leaves the installed packages and the package manager's lock file; `scripts/build` and
 * `scripts/build-all` leave `dist`, and, when they stop early, `dist-esm`; `scripts/mock` leaves Prism's log and
 * PID. The MCP server's `build` also fills `publish` and packs a `.mcpb` bundle from two staging folders.
 */
export const typescriptScriptOutputs: readonly string[] = [
  'node_modules',
  'package-lock.json',
  'pnpm-lock.yaml',
  'yarn.lock',
  '/dist',
  '/dist-esm',
  '/.prism.log',
  '/.prism.pid',
  '/packages/*/dist',
  '/packages/*/publish',
  '/packages/*/bundle-staging',
  '/packages/*/sdk-tarball',
  '/packages/*/*.mcpb',
];
