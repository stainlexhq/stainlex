import type { ICommonJsModule } from '../interfaces/i-common-js-module.js';

/**
 * Reads the function or class a CommonJS module exports as `exports.default`, from a default import of it.
 *
 * @remarks
 * What a default import of such a module holds depends on who loads it: Node and esbuild give `module.exports` (an
 * object whose `default` is the function, unless `module.exports` is the function itself), while Vite and
 * `Bundler` resolution give `exports.default`. Both shapes are typed, so every loader and both TypeScript resolutions
 * read the same function without a cast.
 *
 * @param imported - the default import.
 * @returns the function or class.
 */
export function resolveCommonJsDefault<
  TExport extends ((...parameters: never[]) => unknown) | (new (...parameters: never[]) => unknown),
>(imported: TExport | ICommonJsModule<TExport>): TExport {
  return typeof imported === 'function' ? imported : imported.default;
}
