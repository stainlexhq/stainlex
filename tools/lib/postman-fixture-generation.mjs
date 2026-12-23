// Runs `stainlex postman generate` on a `postman` determinism fixture (F49, task 1409). Shared by
// `tools/hash-build-output.mjs` (hashes the files) and `tools/regenerate-postman-goldens.mjs` (rewrites
// the goldens), so both generate exactly the same way: offline, against the converter `pnpm seed:postman`
// installed.

import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { seededConverterCachePath } from '@stainlex/postman';

/** The repository root, from `tools/lib/`. */
const repositoryRoot = fileURLToPath(new URL('../..', import.meta.url));

/** The converter `pnpm seed:postman` installs. */
const seededConverterDirectory = join(repositoryRoot, seededConverterCachePath);

/** Generating a collection is a few seconds; this is generous. */
const generateTimeoutMs = 240_000;

/**
 * Generates a fixture's Postman collection and environments in a scratch copy of the fixture.
 *
 * @param {string} cliPath the CLI entry point, run with `node`
 * @param {IFixtureSource} fixture the `postman` fixture
 * @param {string} workingDirectory the fixture's scratch copy
 * @returns {string} the directory the collection and environment files were written to
 */
export function generatePostmanFixture(cliPath, fixture, workingDirectory) {
  const specArguments =
    fixture.postmanSpecFileName === null ? [] : ['--spec', fixture.postmanSpecFileName];
  const run = spawnSync(
    process.execPath,
    [cliPath, ...specArguments, 'postman', 'generate', '--out', 'postman', '--format', 'json'],
    {
      cwd: workingDirectory,
      encoding: 'utf8',
      timeout: generateTimeoutMs,
      env: { ...process.env, STAINLEX_POSTMAN_CONVERTER_DIR: seededConverterDirectory },
    },
  );
  if (run.status !== 0) {
    throw new Error(`${fixture.name}: stainlex postman generate exited ${run.status}.
${run.stdout}${run.stderr}`);
  }
  return join(workingDirectory, 'postman');
}
