import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { buildFixtureModel } from '../../test/fixture-model.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import { createShapeWriter } from '../test-support/go-shape-sdk.spec-support.js';
import { SurfaceSelectionService } from './surface-selection.service.js';

/** Resolves the surface a built model is written on, to prove the config rewrite took. */
const surfaceSelectionService = new SurfaceSelectionService();

/** The vendored real-API fixtures (test/fixtures/openapi/). */
const fixturesRoot = fileURLToPath(
  new URL('../../../../../test/fixtures/openapi/', import.meta.url),
);

/** A vendored fixture: its directory and its spec's file name. */
interface IRefusalFixture {
  /** The directory under test/fixtures/openapi/. */
  directory: string;
  /** The spec's file name in it. */
  specFileName: string;
}

/**
 * Builds a vendored fixture's SDK model on one surface: its spec and its config unchanged, but for
 * `options: { enable_v2: true }` under `targets.go` on v2; it asserts the model resolves to the
 * surface asked for.
 *
 * @param fixture - the fixture.
 * @param surface - the surface written.
 * @returns the descriptions of every shape the Go writer refuses, in its order.
 */
async function listRefusals(fixture: IRefusalFixture, surface: GoSurface): Promise<string[]> {
  const source = join(fixturesRoot, fixture.directory);
  const directory = mkdtempSync(join(tmpdir(), 'stainlex-go-refusals-'));
  try {
    copyFileSync(join(source, fixture.specFileName), join(directory, 'openapi.yml'));
    const config = readFileSync(join(source, 'stainless.yml'), 'utf8');
    const goOptions = surface === GoSurface.v2 ? '$1\n    options: { enable_v2: true }' : '$1';
    writeFileSync(
      join(directory, 'stainless.yml'),
      config.replace(/(\n {2}go:\n(?: {4}.*\n)*? {4}module_path: .*)/, goOptions),
    );
    const model = await buildFixtureModel(directory, ['go']);
    // The rewrite must take: a config the pattern misses would silently test v1 as v2.
    expect(surfaceSelectionService.resolveNamingContext(model).surface).toBe(surface);
    return createShapeWriter()
      .inspect(model)
      .shapes.map(({ description }) => description);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

const petstore: IRefusalFixture = { directory: 'petstore-v3', specFileName: 'openapi.json' };
const spotify: IRefusalFixture = { directory: 'spotify', specFileName: 'openapi.yml' };

/** The config placement every Petstore v3 refusal names: `$shared.pet` without its models (task 1366). */
const petstoreSharedRefusals: readonly string[] = [
  'model Pet: uses the model Category, which is not shared (Model/SharedUsesUnshared)',
  'model Pet: uses the model Tag, which is not shared (Model/SharedUsesUnshared)',
];

/**
 * Spotify's offset page item, an `allOf` object no model declares, which the Go pagination lane
 * owns (tasks 1381 onwards).
 */
const spotifyPageItemRefusals: Readonly<Record<GoSurface, string>> = {
  [GoSurface.v1]:
    'method artists.albums.list: pagination scheme offset_page on v1, of an item that is not a declared object model',
  [GoSurface.v2]:
    'method artists.albums.list: pagination of an item that is not a declared object model',
};

/**
 * Each fixture's exact Go refusals on each surface (M18 tasks 1338 and 1342, design 2 §8.10): a
 * change to what Go refuses on Petstore v3 or Spotify must change this list on purpose. Spotify's
 * refusals on both surfaces are pagination only.
 */
const expectedRefusals: ReadonlyArray<readonly [IRefusalFixture, GoSurface, readonly string[]]> = [
  [petstore, GoSurface.v1, petstoreSharedRefusals],
  [petstore, GoSurface.v2, petstoreSharedRefusals],
  [spotify, GoSurface.v1, [spotifyPageItemRefusals[GoSurface.v1]]],
  // A list of inline objects in a v2 response is written since task 1342; only pagination is left.
  [spotify, GoSurface.v2, [spotifyPageItemRefusals[GoSurface.v2]]],
];

describe('the Go refusals of the vendored Petstore v3 and Spotify fixtures (M18 task 1338)', () => {
  it.each(expectedRefusals)(
    'refuses exactly the pinned shapes of %o on %s',
    { timeout: 120_000 },
    async (fixture, surface, expected) => {
      await expect(listRefusals(fixture, surface)).resolves.toEqual(expected);
    },
  );
});
