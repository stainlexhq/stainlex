/**
 * The Deno release stainlex pins: the monitor runs its check scripts on it, and a generated MCP server
 * names it as its optional `deno` dependency, so the sandbox runs on the Deno that was tested (D197).
 *
 * @remarks
 * Declared once, here, because the monitor's pins (`denoPins`) and the generated server's `package.json`
 * are in different packages and neither may import the other. `denoPins.version` reads it.
 */
export const denoPinnedVersion = '2.9.8';
