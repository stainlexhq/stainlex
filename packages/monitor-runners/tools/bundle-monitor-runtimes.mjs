#!/usr/bin/env node
// Builds the monitor's two prebuilt runtimes (F48, M16 task 1009), on `apps/action/tools/bundle-action.mjs`'s pattern:
// `src/aws-lambda.entry.ts` to `dist/runtime/aws-lambda/index.mjs` and `src/cloudflare-workers.entry.ts` to
// `dist/runtime/cloudflare-workers/index.mjs`. `monitor bundle` (task 1011) copies one of them byte for byte and
// writes the bundle's `monitor-data.mjs` beside it, so that module stays an import of the runtime, never bundled.
//
// Workspace packages resolve under the `source` condition, as the tests do, so no package has to be built first. The
// generator packages on the run path declare `"sideEffects": false`, which lets esbuild drop the modules the run never
// reaches, and with them their Node built-ins. The Workers runtime is then scanned: Workers (without `nodejs_compat`)
// has no Node built-ins (imported or `require`d), no `Buffer`, `process` or `setImmediate`, and refuses `eval` and
// `new Function`, so any of those fails the build. The scan reads acorn's tokens, not the text, so a comment or a
// message that names one passes and no literal hides code.
//
// Usage: node tools/bundle-monitor-runtimes.mjs   (from packages/monitor-runners; `pnpm build` runs it)

import { builtinModules } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { tokenizer, tokTypes } from 'acorn';
import { build } from 'esbuild';

const packageRoot = fileURLToPath(new URL('..', import.meta.url));

/** The bundle's data module (appendix §B.1), imported by the runtime beside it and never bundled. */
const dataModuleExternal = '*/monitor-data.mjs';

/** The Node built-ins, with and without the `node:` prefix. */
const nodeBuiltins = new Set(
  builtinModules.flatMap((name) => [name, `node:${name.replace(/^node:/, '')}`]),
);

/** What the Workers runtime may not hold besides a Node built-in import, in the order findings are listed. */
const workersFindings = {
  eval: 'calls eval(), which Workers refuses',
  newFunction: 'calls new Function, which Workers refuses',
  Buffer: 'names Buffer, which Workers has not got without nodejs_compat',
  process: 'names process, which Workers has not got without nodejs_compat',
  setImmediate: 'names setImmediate, which Workers has not got without nodejs_compat',
  require: 'calls require(), which Workers has not got',
  // esbuild's stand-in for a CommonJS dependency's `require` of a module it left external, which throws
  // `Dynamic require of … is not supported` on Workers. Its own `__commonJS` helper declares a `function __require()`,
  // which is not a call.
  __require: 'calls __require(), which throws on Workers',
};

/** The Node globals Workers has not got, named in code or read through brackets as `globalThis["process"]`. */
const nodeGlobals = new Set(['Buffer', 'process', 'setImmediate']);

/** The names of the global object, through which `globalThis.process` or `self.Function` reaches a global. */
const globalObjectNames = new Set(['globalThis', 'self', 'global', 'window']);

/** The functions whose call loads a module: what a string or a plain template in their parentheses names. */
const moduleLoaders = new Set(['require', '__require']);

/**
 * Reads bundled text as JavaScript tokens, with acorn, so comments are skipped and string, template and regex literals
 * are exact: a `//` in a template or a quote in a regex never hides code from the scan.
 *
 * @param {string} runtime the bundled text, an ES module
 * @returns {{ tokens: import('acorn').Token[], problem: string | null }} the tokens read, and why reading stopped early
 */
function readTokens(runtime) {
  const tokens = [];
  try {
    for (const token of tokenizer(runtime, { ecmaVersion: 'latest', sourceType: 'module' })) {
      tokens.push(token);
    }
  } catch (error) {
    return { tokens, problem: `cannot be read as JavaScript (${error.message})` };
  }
  return { tokens, problem: null };
}

/**
 * The module a string or plain-template token names, when it is the specifier of an `import`, `export … from`,
 * `import()`, `require()` or `__require()`.
 *
 * @param {import('acorn').Token[]} tokens every token
 * @param {number} index the literal's position
 * @returns {string | null} the specifier, or `null` when the literal is not one
 */
function readModuleSpecifier(tokens, index) {
  const token = tokens[index];
  const isPlainTemplate =
    token.type === tokTypes.template &&
    tokens[index - 1]?.type === tokTypes.backQuote &&
    tokens[index + 1]?.type === tokTypes.backQuote;
  if (token.type !== tokTypes.string && !isPlainTemplate) {
    return null;
  }
  const before = tokens[isPlainTemplate ? index - 2 : index - 1];
  const isAfterFrom = before?.type === tokTypes.name && before.value === 'from';
  const isAfterImport = before?.type === tokTypes._import;
  const loader =
    before?.type === tokTypes.parenL ? tokens[index - (isPlainTemplate ? 3 : 2)] : null;
  const isLoaderCall =
    loader?.type === tokTypes._import ||
    (loader?.type === tokTypes.name && moduleLoaders.has(loader.value));
  return isAfterFrom || isAfterImport || isLoaderCall ? token.value : null;
}

/**
 * Whether a name token is a property read off something other than the global object, as `queue.process`: such a
 * name is not the global of that name. A property of `globalThis`, `self`, `global` or `window` is the global.
 *
 * @param {import('acorn').Token[]} tokens every token
 * @param {number} index the name's position
 * @returns {{ isMember: boolean, isGlobalMember: boolean }} whether it follows `.` or `?.`, and whether off the global
 */
function readMemberAccess(tokens, index) {
  const before = tokens[index - 1];
  const owner = tokens[index - 2];
  const isMember = before?.type === tokTypes.dot || before?.type === tokTypes.questionDot;
  const isGlobalMember =
    isMember && owner?.type === tokTypes.name && globalObjectNames.has(owner.value);
  return { isMember, isGlobalMember };
}

/**
 * What one token holds that Workers cannot run: a Node global or `eval` named in code (not as the property of anything
 * but the global object), a call of `require` or `__require` (not its declaration), `new Function` or the global
 * object's `Function`, or a string that is exactly a Node global.
 *
 * @param {import('acorn').Token[]} tokens every token
 * @param {number} index the token's position
 * @returns {string | null} the key of `workersFindings`, or `null` when the token is clean
 */
function findForbiddenUse(tokens, index) {
  const token = tokens[index];
  const before = tokens[index - 1];
  if (token.type === tokTypes.string) {
    return nodeGlobals.has(token.value) ? token.value : null;
  }
  if (token.type === tokTypes._new) {
    const after = tokens[index + 1];
    return after?.type === tokTypes.name && after.value === 'Function' ? 'newFunction' : null;
  }
  const { isMember, isGlobalMember } = readMemberAccess(tokens, index);
  if (token.type !== tokTypes.name || (isMember && !isGlobalMember)) {
    return null;
  }
  if (nodeGlobals.has(token.value) || token.value === 'eval') {
    return token.value;
  }
  if (isGlobalMember && token.value === 'Function') {
    return 'newFunction';
  }
  const isCall = tokens[index + 1]?.type === tokTypes.parenL && before?.type !== tokTypes._function;
  return moduleLoaders.has(token.value) && isCall ? token.value : null;
}

// A CommonJS dependency calls `require` for a Node built-in, which an ES module does not have, so the Lambda runtime
// defines it. The import is aliased, because a bundled module may import `createRequire` under its own name.
const lambdaCommonJsShim = [
  "import { createRequire as createBundleRequire } from 'node:module';",
  'const require = createBundleRequire(import.meta.url);',
].join('\n');

/** The options both runtimes share: one ES module, bundled from source, the data module left out. */
const sharedOptions = {
  absWorkingDir: packageRoot,
  bundle: true,
  format: 'esm',
  conditions: ['source'],
  logLevel: 'warning',
  write: false,
};

/**
 * Lists what in a built Workers runtime, or a bundle's data module (task 1011), Workers cannot run.
 *
 * @param {string} runtime the bundled text
 * @returns {string[]} one finding per problem, empty when the runtime is clean
 */
export function scanWorkersRuntime(runtime) {
  const { tokens, problem } = readTokens(runtime);
  const builtins = new Set(
    tokens
      .map((_token, index) => readModuleSpecifier(tokens, index))
      .filter((specifier) => specifier !== null && nodeBuiltins.has(specifier)),
  );
  const forbidden = new Set(tokens.map((_token, index) => findForbiddenUse(tokens, index)));
  return [
    ...[...builtins].map((specifier) => `imports the Node built-in "${specifier}"`),
    ...Object.entries(workersFindings)
      .filter(([key]) => forbidden.has(key))
      .map(([, finding]) => finding),
    ...(problem === null ? [] : [problem]),
  ];
}

/**
 * Writes one built runtime, LF only as esbuild emits it.
 *
 * @param {string} outFile where to write
 * @param {string} runtime the bundled text
 * @returns {Promise<void>} once written
 */
async function writeRuntime(outFile, runtime) {
  await mkdir(dirname(outFile), { recursive: true });
  await writeFile(outFile, runtime);
}

/**
 * Builds the Lambda runtime: Node 22 or later, so Node built-ins stay imports of the platform.
 *
 * @param {string} entryPoint the entry to bundle
 * @param {string} outFile where to write the runtime
 * @returns {Promise<void>} once written
 */
export async function buildLambdaRuntime(entryPoint, outFile) {
  const { outputFiles } = await build({
    ...sharedOptions,
    entryPoints: [entryPoint],
    outfile: outFile,
    platform: 'node',
    target: 'node22',
    external: [dataModuleExternal],
    banner: { js: lambdaCommonJsShim },
  });
  await writeRuntime(outFile, outputFiles[0].text);
}

/**
 * Builds a Workers runtime and refuses it when it holds what Workers cannot run.
 *
 * Node built-ins are left as imports rather than failing to resolve, so a module that the run never reaches can still
 * be dropped by tree shaking, and one that stays is named by the scan.
 *
 * @param {string} entryPoint the entry to bundle
 * @param {string} outFile where to write the runtime
 * @returns {Promise<void>} once written
 * @throws {Error} naming the entry and every finding, when the scan finds any; nothing is written then
 */
export async function buildWorkersRuntime(entryPoint, outFile) {
  const { outputFiles } = await build({
    ...sharedOptions,
    entryPoints: [entryPoint],
    outfile: outFile,
    platform: 'browser',
    target: 'es2022',
    conditions: [...sharedOptions.conditions, 'workerd', 'worker'],
    external: [dataModuleExternal, ...nodeBuiltins],
  });
  const runtime = outputFiles[0].text;
  const findings = scanWorkersRuntime(runtime);
  if (findings.length > 0) {
    throw new Error(
      `The Workers runtime of ${entryPoint} cannot run on Workers: it ${findings.join('; it ')}.`,
    );
  }
  await writeRuntime(outFile, runtime);
}

/**
 * Builds both prebuilt runtimes, `<outDirectory>/aws-lambda/index.mjs` and `<outDirectory>/cloudflare-workers/index.mjs`.
 *
 * @param {string} outDirectory where to write them; the package build uses `dist/runtime`
 * @returns {Promise<void>} once both are written
 * @throws {Error} when the Workers runtime fails its scan
 */
export async function buildMonitorRuntimes(outDirectory) {
  await buildWorkersRuntime(
    resolve(packageRoot, 'src', 'cloudflare-workers.entry.ts'),
    resolve(outDirectory, 'cloudflare-workers', 'index.mjs'),
  );
  await buildLambdaRuntime(
    resolve(packageRoot, 'src', 'aws-lambda.entry.ts'),
    resolve(outDirectory, 'aws-lambda', 'index.mjs'),
  );
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await buildMonitorRuntimes(resolve(packageRoot, 'dist', 'runtime'));
}
