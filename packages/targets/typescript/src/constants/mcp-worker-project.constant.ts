import { mcpServerDependencies } from './mcp-server-dependencies.constant.js';

/** What stands in `wrangler.jsonc` until the user puts the id of a KV namespace there. */
export const mcpWorkerKvIdPlaceholder = '<your-kv-namespace-id>';

/**
 * The settings of every generated Worker (`wrangler.jsonc`), but for its name.
 *
 * @remarks
 * The date fixes how the Workers runtime behaves; it is no later than the runtime of the pinned `wrangler`. The flags are
 * Cloudflare's: `nodejs_compat` gives the modules of Node that the server and the SDK use, and
 * `global_fetch_strictly_public` keeps a request to a client's own address on the public network, which the OAuth
 * provider asks for (https://developers.cloudflare.com/workers/configuration/compatibility-flags/ and
 * `docs/authorization-server.md` of `@cloudflare/workers-oauth-provider` 1.5.0, read on 2026-12-26).
 */
export const mcpWorkerRuntime = {
  main: 'src/index.ts',
  compatibility_date: '2026-12-01',
  compatibility_flags: ['nodejs_compat', 'global_fetch_strictly_public'],
  // The READMEs that `search_docs` looks through.
  rules: [{ type: 'Text', globs: ['**/*.md'], fallthrough: true }],
};

/**
 * The Worker's `.gitignore`: installed packages, what `wrangler` leaves and the files it reads local secrets from. Written from
 * here and not a template, because npm leaves every `.gitignore` out of the packages it publishes, stainlex's own too.
 */
export const mcpWorkerGitignore = '.dev.vars*\n.env*\n.wrangler\nnode_modules\n';

/** The compiler options of the Worker, which checks the server's shared sources as well as its own. */
export const mcpWorkerCompilerOptions = {
  target: 'es2022',
  lib: ['es2022'],
  types: ['@cloudflare/workers-types', 'node'],
  module: 'esnext',
  moduleResolution: 'bundler',
  // `src/json.d.ts` gives the types of the large files instead.
  resolveJsonModule: false,
  esModuleInterop: true,
  noEmit: true,
  strict: true,
  exactOptionalPropertyTypes: true,
  noUncheckedIndexedAccess: true,
  noImplicitOverride: true,
  noPropertyAccessFromIndexSignature: true,
  skipLibCheck: true,
};

/** What every Worker's `package.json` holds, but for its name. */
export const mcpWorkerPackage = {
  version: '0.0.0',
  private: true,
  type: 'module',
  scripts: { dev: 'wrangler dev', deploy: 'wrangler deploy', typecheck: 'tsc' },
  dependencies: mcpServerDependencies.worker,
  devDependencies: mcpServerDependencies.workerDevelopment,
};
