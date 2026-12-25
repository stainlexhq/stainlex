import { copyFileSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { IGoTargetModel } from '@stainlex/sdk-model';
import { describe, expect, it } from 'vitest';

import { resolveFixtureConfigPath } from '../../../../../test/support/fixture-config-path.mjs';
import { buildFixtureModel } from '../../test/fixture-model.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import { createShapeWriter, writeShapeSdk } from '../test-support/go-shape-sdk.spec-support.js';

const repositoryRoot = fileURLToPath(new URL('../../../../../', import.meta.url));
const conformanceRoot = 'packages/conformance/fixtures';

/** Every fixture with a Go target, and every conformance fixture, which the conformance run gives one. */
const fixtureDirectories = [
  ...readdirSync(join(repositoryRoot, conformanceRoot)).map((name) => `${conformanceRoot}/${name}`),
  'test/fixtures/breaking-parity',
  'test/fixtures/determinism/go',
  'test/fixtures/openapi/petstore-v3',
  'test/fixtures/openapi/spotify',
  'test/fixtures/readme-targets',
  'test/fixtures/sdk-model/property-order',
  'test/fixtures/snippets',
];

/** The Go target a fixture with none of its own is written with. */
const defaultGoTarget: IGoTargetModel | null = (
  await buildFixtureModel(join(repositoryRoot, conformanceRoot, 'client-core'), ['go'])
).goTarget;

/**
 * Lists the Go files the writer gives a fixture in the SDK's root package.
 *
 * @param fixture - the fixture's directory, from the repository's root.
 * @param surface - the surface written.
 * @returns the file names in order; `null` when the writer refuses the fixture on that surface.
 */
async function listRootGoFiles(fixture: string, surface: GoSurface): Promise<string[] | null> {
  const source = join(repositoryRoot, fixture);
  const directory = mkdtempSync(join(tmpdir(), 'stainlex-go-file-names-'));
  try {
    const spec = readdirSync(source).find((name) => /^openapi\.(?:ya?ml|json)$/u.test(name)) ?? '';
    copyFileSync(join(source, spec), join(directory, 'openapi.yml'));
    copyFileSync(resolveFixtureConfigPath(source), join(directory, 'stainless.yml'));
    const model = await buildFixtureModel(directory, ['go']);
    const goTarget = model.goTarget ?? defaultGoTarget;
    const files = await writeShapeSdk(createShapeWriter(), {
      ...model,
      goTarget: goTarget === null ? null : { ...goTarget, enableV2: surface === GoSurface.v2 },
    });
    const names = files
      .map(({ path }) => path)
      .filter((path) => path.endsWith('.go') && !path.includes('/'))
      .sort();
    return names.length === 0 ? null : names;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

/**
 * The snapshot was written with the names of before M8 task 736 (`b481e9f82`), so a change to any
 * existing file name of any fixture fails here.
 */
describe('the Go file names of every fixture (M8 task 736)', () => {
  it.each([GoSurface.v1, GoSurface.v2])(
    'are the ones of before the clash rule on %s',
    { timeout: 300_000 },
    async (surface) => {
      const names: Record<string, string[] | null> = {};
      for (const fixture of fixtureDirectories) {
        names[fixture] = await listRootGoFiles(fixture, surface);
      }

      expect(Object.values(names).filter((files) => files !== null).length).toBeGreaterThan(20);
      expect(names).toMatchSnapshot();
    },
  );
});
