// `pnpm reference:fetch [fixture]`: downloads the pinned files of one reference fixture (or of every
// fixture below `test/reference/`), refuses each unless its SHA-256 is the pinned one, and stores it in
// the git-ignored `test/reference/.cache/`. A fixture whose repository is not pinned yet is pinned once
// and its `reference.json` rewritten with the SHA-256s.
//
// Nothing fetched is committed, and nothing fetched is ever executed: it is read as data.
//
// Run by Node directly, with its built-in type stripping, so it uses only erasable TypeScript and
// imports nothing but Node built-ins, the fetcher and the retry. A 429, a 5xx or a network error is tried again; a 404 or
// a wrong SHA-256 fails at once.

import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

import { createRetryingFetch } from '../support/retrying-fetch.mts';
import { fetchReferenceFixture, listReferenceFixtureNames } from './reference-fetcher.ts';

/** `test/reference/`: one directory per fixture, each holding a `reference.json`. */
const referenceRoot = fileURLToPath(new URL('.', import.meta.url));

/** Where the fetched files are kept: git-ignored, so none is committed. */
const cacheRoot = join(referenceRoot, '.cache');

/** The fixture named on the command line, if any; else every fixture is fetched. */
const requestedFixture = process.argv[2];
const fixtureNames =
  requestedFixture === undefined ? listReferenceFixtureNames(referenceRoot) : [requestedFixture];

const retryingFetch = createRetryingFetch(fetch, (milliseconds) => wait(milliseconds));

for (const name of fixtureNames) {
  try {
    const pinsWritten = await fetchReferenceFixture(
      join(referenceRoot, name, 'reference.json'),
      cacheRoot,
      retryingFetch,
    );
    if (pinsWritten > 0) {
      console.log(`Wrote ${String(pinsWritten)} pins for ${name}.`);
    }
    console.log(`Fetched ${name}.`);
  } catch (error) {
    process.exitCode = 1;
    console.error(
      `Did not fetch ${name}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}
