/**
 * The Deno release stainlex pins: the monitor runs its check scripts on it, and the sandbox of a generated MCP server
 * is tested on it (D197).
 *
 * @remarks
 * `denoPins.version` reads it. The npm package `deno` has no release of this version, so a generated server's
 * `package.json` names the next one (`mcpDenoVersions` in the TypeScript target).
 */
export const denoPinnedVersion = '2.9.8';
