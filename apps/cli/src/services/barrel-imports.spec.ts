import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { build } from 'esbuild';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createBarrelImportRewriter } from '../../../../tools/lib/barrel-imports.mjs';

/** A package with one export of each form an `index.ts` uses, and one the rewriter does not read. */
const packageFiles = {
  'package.json':
    '{ "name": "@stainlex/kit", "type": "module", "exports": { ".": "./index.ts", "./one": "./one.ts" } }',
  'index.ts': [
    "export { one, type IOne } from './one.js';",
    "export { two as renamed } from './two.js';",
    "export * from './more.exports.js';",
    "export const local = 'local';",
    '',
  ].join('\n'),
  'one.ts': "export interface IOne { a: string }\nexport const one = 'one';\n",
  'two.ts': "export const two = 'two';\n",
  'more.exports.ts': "export { three } from './three.js';\n",
  'three.ts': "export const three = 'three';\n",
};

describe('barrel-imports', () => {
  let directory: string;

  /** Writes a file under the scratch directory. */
  const write = (path: string, content: string): void => {
    mkdirSync(dirname(join(directory, path)), { recursive: true });
    writeFileSync(join(directory, path), content);
  };

  /** Bundles one entry through the rewriter and returns the files the bundle reached, by name. */
  const listReached = async (entry: string): Promise<string[]> => {
    write('main.ts', entry);
    const { metafile } = await build({
      absWorkingDir: directory,
      entryPoints: ['main.ts'],
      bundle: true,
      format: 'esm',
      metafile: true,
      write: false,
      logLevel: 'silent',
      plugins: [
        {
          name: 'rewrite',
          setup(pluginBuild): void {
            const rewrite = createBarrelImportRewriter(pluginBuild);
            pluginBuild.onLoad({ filter: /\.ts$/ }, async ({ path }) => ({
              contents: await rewrite(readFileSync(path, 'utf8'), path),
              loader: 'ts',
            }));
          },
        },
      ],
    });
    return Object.keys(metafile.inputs)
      .map((path) => path.split('/').at(-1) ?? '')
      .sort();
  };

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'stainlex-barrel-imports-'));
    for (const [name, content] of Object.entries(packageFiles)) {
      write(join('node_modules/@stainlex/kit', name), content);
    }
  });

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  it('reaches only the declaring file of a direct, a renamed and a star export', async () => {
    const reached = await listReached(
      "import {\n  one,\n  type IOne,\n  renamed as second,\n  three,\n} from '@stainlex/kit';\nconsole.log(one as IOne['a'], second, three);\n",
    );

    expect(reached).toEqual(['main.ts', 'one.ts', 'three.ts', 'two.ts']);
  });

  it('reaches only the declaring file of a re-export', async () => {
    expect(await listReached("export { one as first } from '@stainlex/kit';")).toEqual([
      'main.ts',
      'one.ts',
    ]);
  });

  it('reaches the one file of an export path that names it', async () => {
    expect(
      await listReached("import { one } from '@stainlex/kit/one';\nconsole.log(one);"),
    ).toEqual(['main.ts', 'one.ts']);
  });

  it('reaches nothing for an import of types', async () => {
    const reached = await listReached(
      "import type { IOne } from '@stainlex/kit';\nimport { type IOne as IAlso } from '@stainlex/kit';\nexport const a: IOne & IAlso = { a: '' };\n",
    );

    expect(reached).toEqual(['main.ts']);
  });

  it.each([
    ['an export declared in index.ts', "import { local } from '@stainlex/kit';", 'imports local'],
    ['a namespace import', "import * as kit from '@stainlex/kit';", 'import * as kit'],
    ['an import for effect', "import '@stainlex/kit';", "import '@stainlex/kit'"],
    ['a star re-export', "export * from '@stainlex/kit';", 'export * from'],
  ])('fails on %s', async (_form, entry, named) => {
    await expect(listReached(`${entry}\n`)).rejects.toThrow(named);
  });
});
