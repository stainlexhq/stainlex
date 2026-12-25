/**
 * The Deno the generated MCP server runs submitted code on (F31, D192).
 *
 * @remarks
 * `minimum` is the major and minor version of the monitor's `denoPins`, which `tools/seed-deno.mjs` seeds and the
 * specs of the sandbox run on; `test/support/mcp-deno-version.spec.ts` keeps the two together. The npm package `deno` has
 * no release 2.9.8, the pinned one: 2.9.9 is the next, so that is what the optional dependency installs.
 */
export const mcpDenoVersions = {
  /** The oldest Deno the server accepts. */
  minimum: '2.9',
  /** The version of the optional npm dependency `deno`. */
  installed: '2.9.9',
};
