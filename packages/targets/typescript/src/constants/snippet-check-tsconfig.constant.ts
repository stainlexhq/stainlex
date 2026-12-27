import { snippetUnitDirectory } from '@stainlex/writer-kit';

import { tsconfigFileName } from './tsconfig-file-name.constant.js';

/** The check-only tsconfig that type-checks the generated snippets against the SDK (F36, task 717). */
export const snippetCheckTsconfigFileName = 'tsconfig.snippets.json';

/**
 * `tsconfig.snippets.json`, beside the check tsconfig in the check-only directory: it type-checks
 * every snippet unit against the SDK.
 *
 * @remarks
 * Like `tsconfig.readme.json` it extends the check tsconfig and overrides only `module`: a snippet
 * is a whole program that uses top-level `await`, which tsc refuses under the SDK's `commonjs`
 * (TS1378) and allows from `es2022`. `moduleDetection: force` makes every unit a module, so a
 * hand-written snippet with no import cannot clash with another's names. The SDK's own config is
 * unchanged.
 */
export const snippetCheckTsconfig = {
  extends: `./${tsconfigFileName}`,
  compilerOptions: { module: 'es2022', moduleDetection: 'force' },
  include: [`${snippetUnitDirectory}/*.ts`],
};
