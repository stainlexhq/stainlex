#!/usr/bin/env node
// Generates `docs/targets/support-matrix.md` from the target writers' refusal registries, their
// release state and the artefacts their language profiles write (design v1 §6.2, H-11 (a)).
//
// The registries are the single source of which shapes a target refuses and why, so the page is read
// from them at run time (the workspace's TypeScript source, as `generate-cli-reference.mjs` loads it)
// and never typed by hand. `--check` (run by `pnpm harness`) writes nothing and exits 1 when the
// committed page no longer matches the registries.
//
// Usage: node tools/generate-support-matrix.mjs [--check] [--root <dir>]   (default root: the repository)
//   --check  change nothing; exit 1 when the page is stale or missing
//   --root   the repository whose docs/targets is written (the registries are always this one's)

import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { register } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { resolveProjectRoot } from './lib/source-walk.mjs';
import { renderSupportMatrix, toSupportMatrixTarget } from './lib/support-matrix-render.mjs';

const sourceRoot = resolve(fileURLToPath(new URL('..', import.meta.url)));
const projectRoot = resolveProjectRoot();
const isCheck = process.argv.includes('--check');
const pagePath = 'docs/targets/support-matrix.md';

/**
 * Loads a workspace package's source entry, so no build is needed first.
 *
 * @param {string} directory the package's directory under `packages/`
 * @returns {Promise<Record<string, any>>} the package's exports
 */
function loadPackage(directory) {
  return import(pathToFileURL(resolve(sourceRoot, 'packages', directory, 'src', 'index.ts')).href);
}

/**
 * Reads what the support matrix is rendered from, off the real writers. A target is every directory
 * under `packages/targets`: its `create<Name>Module` factory gives the writer, and its one exported
 * `*RefusalRegistry` the refusals, with an optional `*UnconfirmedForms`, so a new target or registry is read without a change here.
 *
 * @returns {Promise<import('./interfaces/support-matrix.interface.ts').ISupportMatrixInput>} the input
 */
async function readWriters() {
  register('../apps/cli/tools/source-loader.mjs', import.meta.url);
  const { ModelNamingService } = await loadPackage('sdk-model');
  const { ArtefactKind } = await loadPackage('writer-kit');
  const { nodeTargetSynonyms, honouredKeys } = await loadPackage('config');
  const { targetsSchema } = await import(
    pathToFileURL(resolve(sourceRoot, 'packages/config/src/schemas/targets-config.schema.ts')).href
  );
  const targets = [];

  for (const directory of await readdir(resolve(sourceRoot, 'packages', 'targets'))) {
    const exports = await loadPackage(`targets/${directory}`);
    const factoryNames = Object.keys(exports).filter((name) => /^create\w+Module$/u.test(name));
    const registryNames = Object.keys(exports).filter((name) => name.endsWith('RefusalRegistry'));

    if (factoryNames.length !== 1 || registryNames.length !== 1) {
      throw new Error(
        `targets/${directory} must export one create*Module and one *RefusalRegistry; found ${factoryNames} and ${registryNames}.`,
      );
    }

    const module = exports[factoryNames[0]](new ModelNamingService());
    const writer = Object.entries(module).find(([name]) => name.endsWith('Writer'))[1];

    const formsName = Object.keys(exports).find((name) => name.endsWith('UnconfirmedForms'));

    targets.push(
      toSupportMatrixTarget(writer, exports[registryNames[0]], exports[formsName ?? ''] ?? []),
    );
  }

  return {
    targets,
    artefactKinds: Object.values(ArtefactKind),
    migrationKeys: honouredKeys
      .filter((key) => /^targets\.\w+\.options\.\w*migration$/u.test(key))
      .map((key) => {
        const name = key.split('.')[1];

        return { key, target: nodeTargetSynonyms[name] ?? name };
      }),
    targetsWithoutWriter: Object.keys(targetsSchema.properties).filter(
      (name) =>
        nodeTargetSynonyms[name] === undefined && !targets.some((target) => target.name === name),
    ),
  };
}

const text = renderSupportMatrix(await readWriters());
const absolutePath = join(projectRoot, ...pagePath.split('/'));

if (!isCheck) {
  await mkdir(dirname(absolutePath), { recursive: true });
  await writeFile(absolutePath, text);
  console.log(`Wrote ${pagePath}.`);
} else if ((await readFile(absolutePath, 'utf8').catch(() => null)) !== text) {
  console.log(`${pagePath}: stale or missing. Run node tools/generate-support-matrix.mjs.`);
  process.exit(1);
} else {
  console.log('The support matrix matches the registries.');
}
