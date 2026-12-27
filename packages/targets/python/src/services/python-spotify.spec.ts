import { fileURLToPath } from 'node:url';

import type { ISdkModel } from '@stainlex/sdk-model';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildFixtureModel } from '../../test/fixture-model.js';
import { createTestPythonModule } from './python-fixture.spec-support.js';

/** The vendored Spotify spec and its Stainless config (M18 fixtures), its lists paged by offset. */
const spotifyDirectory = fileURLToPath(
  new URL('../../../../../test/fixtures/openapi/spotify/', import.meta.url),
);

describe('the Spotify fixture (M18 task 1326)', () => {
  let model: ISdkModel;

  beforeAll(async () => {
    model = await buildFixtureModel(spotifyDirectory, ['python'], 'openapi.yml');
  }, 120_000);

  it('builds Python: its offset_page scheme and every method are written, none refused', () => {
    const { shapes } = createTestPythonModule().pythonWriter.inspect(model);

    expect(shapes.map(({ description }) => description)).toEqual([]);
  });

  it('writes the offset_page page classes into pagination.py', async () => {
    const files = await createTestPythonModule().pythonWriter.write(model, {
      generatorVersion: '0.0.0-test',
      sdkJson: null,
      dependencyReleases: new Map(),
    });
    const pagination = files.find(({ path }) => path.endsWith('/pagination.py'));

    expect(pagination?.content).toContain('class SyncOffsetPage(');
    expect(pagination?.content).toContain('class AsyncOffsetPage(');
  });
});
