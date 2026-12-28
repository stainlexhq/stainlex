import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { IMonitorBuildSource } from '@stainlex/monitor';
import { afterAll, describe, expect, it } from 'vitest';

import { createStainlexCore } from '../../../core/src/core.module.js';
import type { ICoreOptions } from '../../../core/src/interfaces/i-core-options.js';
import {
  listDeterminismFixtures,
  resolvePostmanGoldenDirectory,
} from '../../../../test/support/determinism-fixtures.mjs';
import type { IFixtureSource } from '../../../../test/support/interfaces/i-determinism-manifest.js';
import { stageFixture } from '../../../../test/support/stage-fixture.mjs';
import { OpenApiToPostmanCollectionConverter } from './openapi-to-postman.collection-converter.js';
import { PostmanCollectionSchemaService } from './postman-collection-schema.service.js';
import { requireSeeded } from './postman-converter.spec-support.js';

/** The repository root, from `src/services/`. */
const repositoryRoot = fileURLToPath(new URL('../../../../', import.meta.url));

/**
 * The fixtures of design 2 section 8: the `postman` fixtures of the determinism list, so the goldens, their
 * regeneration (`tools/regenerate-postman-goldens.mjs`) and the cross-machine compare cover the same ones.
 */
const fixtures = listDeterminismFixtures(repositoryRoot).filter(
  ({ target }) => target === 'postman',
);

/** The fixed ports every core here is built with. */
const fixedOptions: ICoreOptions = {
  clock: { now: () => new Date(0) },
  random: { nextFloat: () => 0.5 },
};

/**
 * Generates a fixture's collection and environments through the real pipeline and the seeded converter.
 *
 * @param fixture - the fixture.
 * @param scratchRoot - a directory to copy the fixture into.
 * @returns the generated directory.
 */
async function generate(fixture: IFixtureSource, scratchRoot: string): Promise<string> {
  const startDirectory = mkdtempSync(join(scratchRoot, 'fixture-'));
  stageFixture(fixture.directory, startDirectory);
  const buildSource: IMonitorBuildSource = {
    startDirectory,
    configOverride: null,
    specOverrides: fixture.postmanSpecFileName === null ? [] : [fixture.postmanSpecFileName],
    isVerbose: false,
    allowRemoteRefs: false,
  };
  const { postman } = createStainlexCore({
    ...fixedOptions,
    postmanPartOverrides: { converter: new OpenApiToPostmanCollectionConverter(requireSeeded()) },
  });
  const outcome = await postman.generate({
    buildSource,
    outputDirectory: 'postman/',
    isDryRun: false,
  });
  expect(outcome.isFailing).toBe(false);
  return join(startDirectory, 'postman');
}

/**
 * Lists a directory's files, sorted.
 *
 * @param directory - the directory.
 * @returns the file names.
 */
function listFileNames(directory: string): string[] {
  return readdirSync(directory).sort();
}

describe('postman goldens (F49, task 1409)', () => {
  const scratchRoot = mkdtempSync(join(tmpdir(), 'stainlex-postman-golden-'));

  afterAll(() => {
    rmSync(scratchRoot, { recursive: true, force: true });
  });

  it('covers the six fixtures of design 2 section 8', () => {
    expect(fixtures.map(({ name }) => name)).toEqual([
      'postman/petstore-swagger2',
      'postman/monitor-cards',
      'postman/acme-m1',
      'postman/conformance-auth',
      'postman/conformance-auth-oauth',
      'postman/conformance-pagination',
    ]);
  });

  it.each(fixtures.map((fixture) => [fixture.name, fixture] as const))(
    'matches the golden for %s',
    async (_name, fixture) => {
      const generated = await generate(fixture, scratchRoot);
      const expected = resolvePostmanGoldenDirectory(repositoryRoot, fixture);

      expect(listFileNames(generated)).toEqual(listFileNames(expected));
      for (const fileName of listFileNames(expected)) {
        expect(readFileSync(join(generated, fileName), 'utf8')).toBe(
          readFileSync(join(expected, fileName), 'utf8'),
        );
      }
    },
    60_000,
  );

  it('validates every golden against the v2.1 schema', () => {
    const schema = new PostmanCollectionSchemaService();
    for (const fixture of fixtures) {
      const expected = resolvePostmanGoldenDirectory(repositoryRoot, fixture);
      const collections = listFileNames(expected).filter((name) =>
        name.endsWith('.postman_collection.json'),
      );

      expect(collections, fixture.name).toHaveLength(1);
      for (const name of collections) {
        expect(() =>
          schema.requireValidCollection(readFileSync(join(expected, name), 'utf8')),
        ).not.toThrow();
      }
    }
  });
});
