import { mcpDenoVersions } from './mcp-deno-version.constant.js';

/**
 * The npm dependencies of a generated MCP server (`packages/mcp-server/package.json`, F31), grouped by
 * where the server runs, each group a package name to version map in the order it is written.
 *
 * @remarks
 * Declared once here. The seed (`tools/seed-sdk-store.mjs`) installs this list into the offline pnpm
 * store, and CI hashes this file into the seed's cache key, so a changed version re-seeds. It is the
 * only place these versions live: the generated server's packages are never in stainlex's own
 * `pnpm-lock.yaml` (stack decisions v8, S21 narrowed).
 *
 * `server` is the stdio and streamable-HTTP server every generated MCP package carries.
 * `@modelcontextprotocol/sdk` is a v1 caret range, so an end user takes v1 patch releases without
 * regenerating (stack decisions v8, S21); it is seeded at 1.32.3. `fuse.js` and `minisearch` are the
 * docs-search libraries (S23). The remaining packages are the runtime list of Stainless's own MCP
 * server (`stainless-api-typescript` `packages/mcp-server/package.json` at f376717) at the versions
 * the `yarn.lock` of the Stainless-generated `runloop-api-client-ts` MCP package resolves (0920ed3,
 * 2026-03-18; stack decisions v7), without its leftover tarballs (`jq-web`, `tsc-multi`) and
 * `zod-to-json-schema`. `@anthropic-ai/mcpb` is the DXT bundler. The Deno worker library of v7's S22
 * is dropped (stack decisions v8, D175): code runs on a Deno that the server starts itself.
 *
 * `serverOptional` is that Deno, for a server that runs code: an install that leaves it out, or a machine it has no
 * program for, uses `DENO_PATH` or `PATH` instead (D192). The seed does not hold it: it is about 100 MB, and the
 * specs run on the Deno of `tools/seed-deno.mjs`.
 *
 * `serverDevelopment` is what only the server's own build needs: the bundler, and the declarations of a runtime
 * package that ships none (M9 task 744).
 *
 * M9 task 759 adds the Cloudflare Worker group to this object.
 */
export const mcpServerDependencies = {
  server: {
    '@modelcontextprotocol/sdk': '^1.32.3',
    express: '5.2.1',
    'fuse.js': '7.1.0',
    minisearch: '7.2.0',
    pino: '10.3.1',
    'pino-http': '11.0.0',
    qs: '6.14.1',
    typescript: '5.8.3',
    yargs: '17.7.2',
    zod: '3.25.76',
  },
  serverOptional: {
    deno: mcpDenoVersions.installed,
  },
  serverDevelopment: {
    '@anthropic-ai/mcpb': '2.1.2',
    '@types/yargs': '17.0.35',
  },
};
