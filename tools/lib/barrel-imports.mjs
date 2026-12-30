// Points a workspace module's imports of another workspace package at the files that declare them, while the CLI is
// bundled.
//
// esbuild splits a bundle by file: a chunk holds every file its entry reaches, and a package's `index.ts` reaches the
// whole package, used or not. One enum imported from `@stainlex/migrate` would therefore put all of it, and what it
// imports in turn, into the chunk every command loads. An import of the declaring file reaches that file alone. The
// packages declare `"sideEffects": false`, so skipping an `index.ts` skips nothing it does.

import { readFile } from 'node:fs/promises';
import { dirname } from 'node:path';

/** An `import` or `export` `{ … } from '@stainlex/…';` statement: the keyword, its bindings, then its specifier. */
const importPattern = /^(import|export) \{([^}]*)\} from '(@stainlex\/[^']+)';$/gm;

/** A value import or re-export of a workspace package in any other form: one it cannot rewrite. */
const unreadPattern = /^(?:import|export) (?!type )(?:[^;]*? from )?'@stainlex\/[^']+';$/m;

/** An `export { … } from '…';` or `export * from '…';` statement: its bindings, or none, then its specifier. */
const reExportPattern = /^export (?:\{([^}]*)\}|\*) from '([^']+)';$/gm;

/**
 * Splits a clause into its bindings.
 *
 * @param {string} clause the text between the braces, such as `a, type B, c as d`
 * @returns {{ name: string, alias: string, text: string }[]} each value: its name in the module it comes from, its name
 *   in this one, and its text. The types are left out: a bundle has none.
 */
const readBindings = (clause) =>
  clause
    .split(',')
    .map((binding) => binding.trim())
    .filter((text) => text !== '' && !text.startsWith('type '))
    .map((text) => {
      const [name, alias = name] = text.split(/\s+as\s+/);
      return { name, alias, text };
    });

/**
 * Keeps what an asynchronous function returns for each set of arguments: a build asks for the same names, specifiers
 * and files thousands of times, and asking esbuild again made the bundle ten times slower.
 *
 * @template TResult
 * @param {(...args: string[]) => Promise<TResult>} compute the function
 * @returns {(...args: string[]) => Promise<TResult>} the same function, computing each result once
 */
function remember(compute) {
  /** @type {Map<string, Promise<TResult>>} */
  const results = new Map();
  return (...args) => {
    const key = args.join(' ');
    const result = results.get(key) ?? compute(...args);
    results.set(key, result);
    return result;
  };
}

/**
 * Creates the rewriter of one build.
 *
 * @param {import('esbuild').PluginBuild} build resolves each specifier as the bundle does
 * @returns {(source: string, path: string) => Promise<string>} rewrites a module's `@stainlex/*` imports and re-exports. It throws on
 *   a form of import or export it does not read, so one can never put a whole package back into the first chunk unseen.
 */
export function createBarrelImportRewriter(build) {
  const readSource = remember((path) => readFile(path, 'utf8'));
  const resolvePath = remember(async (resolveDir, specifier) => {
    const { path } = await build.resolve(specifier, { kind: 'import-statement', resolveDir });
    return path;
  });

  /** Follows the re-exports of `name` from `path` to the file that declares it; `null` when there is none. */
  const findDeclaration = remember(async (path, name) => {
    for (const [, clause, specifier] of (await readSource(path)).matchAll(reExportPattern)) {
      const isStar = clause === undefined;
      const binding = isStar ? { name } : readBindings(clause).find(({ alias }) => alias === name);
      if (binding !== undefined) {
        const target = await resolvePath(dirname(path), specifier);
        const declaration = await findDeclaration(target, binding.name);
        if (declaration !== null || !isStar) {
          return declaration ?? { path: target, name: binding.name };
        }
      }
    }
    return null;
  });

  const rewriteBinding = async (keyword, { name, alias }, index, path) => {
    const isDeclaringFile = !(await readSource(index)).match(reExportPattern);
    const declaration = isDeclaringFile
      ? { path: index, name }
      : await findDeclaration(index, name);
    if (declaration === null) {
      throw new Error(
        `${path} imports ${name}, which ${index} does not export as \`export { ${name} } from '…';\`, the form the CLI's bundle reads.`,
      );
    }
    return `${keyword} { ${declaration.name} as ${alias} } from ${JSON.stringify(declaration.path)};`;
  };

  return async (source, path) => {
    let rewritten = source;
    for (const [statement, keyword, clause, specifier] of source.matchAll(importPattern)) {
      const index = await resolvePath(dirname(path), specifier);
      const statements = await Promise.all(
        readBindings(clause).map((binding) => rewriteBinding(keyword, binding, index, path)),
      );
      rewritten = rewritten.replace(statement, () => statements.join(' '));
    }
    const unread = unreadPattern.exec(rewritten);
    if (unread !== null) {
      throw new Error(`${path}: the CLI's bundle does not read this form: ${unread[0]}`);
    }
    return rewritten;
  };
}
