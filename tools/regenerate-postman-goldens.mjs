#!/usr/bin/env node
// Rewrites the Postman goldens under `test/fixtures/postman/<fixture>/expected/` from the built CLI
// (F49, task 1409), for the `postman/*` fixtures of `test/support/determinism-fixtures.mts`. Review the
// diff before committing: a golden changes only when the output is meant to.
//
// Needs `pnpm build` and `pnpm seed:postman` first.
//
// Usage: node tools/regenerate-postman-goldens.mjs

import { cpSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  listDeterminismFixtures,
  resolvePostmanGoldenDirectory,
} from '../test/support/determinism-fixtures.mts';
import { stageFixture } from '../test/support/stage-fixture.mts';
import { generatePostmanFixture } from './lib/postman-fixture-generation.mjs';

const repositoryRoot = fileURLToPath(new URL('..', import.meta.url));
const cliPath = join(repositoryRoot, 'apps/cli/dist/main.js');
const scratchRoot = mkdtempSync(join(tmpdir(), 'stainlex-postman-goldens-'));

try {
  const fixtures = listDeterminismFixtures(repositoryRoot).filter(
    ({ target }) => target === 'postman',
  );
  for (const fixture of fixtures) {
    const workingDirectory = join(scratchRoot, fixture.name.replaceAll('/', '-'));
    stageFixture(fixture.directory, workingDirectory);
    const generated = generatePostmanFixture(cliPath, fixture, workingDirectory);
    const expected = resolvePostmanGoldenDirectory(repositoryRoot, fixture);
    rmSync(expected, { recursive: true, force: true });
    mkdirSync(expected, { recursive: true });
    cpSync(generated, expected, { recursive: true });
    console.log(`wrote ${expected}`);
  }
} finally {
  rmSync(scratchRoot, { recursive: true, force: true });
}
