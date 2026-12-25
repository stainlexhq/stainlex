import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { type IJsonObject, toPosixPath } from '@stainlex/config';
import { afterAll, describe, expect, it } from 'vitest';

import { createCollector, fernImporterParts } from './fern-import.spec-support.js';
import { RootMergeTransformService } from './root-merge-transform.service.js';

const scratchDirectory = mkdtempSync(join(tmpdir(), 'stainlex-root-merge-'));
const specPath = toPosixPath(join(scratchDirectory, 'openapi.json'));
const spec: IJsonObject = {
  openapi: '3.1.0',
  info: { title: 'Plants', version: '1' },
  servers: [{ url: 'https://old.example.com' }],
  paths: { '/plants': { get: { responses: { '200': { description: 'ok' } } } } },
};
const service = new RootMergeTransformService();

/** The spec as the build reads it once the transforms are applied. */
async function applyTransforms(transforms: readonly IJsonObject[]): Promise<IJsonObject> {
  writeFileSync(specPath, JSON.stringify(spec));
  const collector = createCollector();
  const loaded = await fernImporterParts.importSpecGuessService.load(
    specPath,
    transforms,
    collector,
  );
  expect(collector.list().filter(({ code }) => code === 'Transform/Failed')).toEqual([]);
  if (loaded === null) {
    throw new Error('the spec did not load');
  }
  return loaded.bundledDocument;
}

describe('RootMergeTransformService', () => {
  afterAll(() => {
    rmSync(scratchDirectory, { recursive: true, force: true });
  });

  it('merges an object, replaces a list and makes a key the spec lacks', async () => {
    const value: IJsonObject = {
      info: { description: 'All plants.' },
      servers: [{ url: 'https://api.example.com' }],
      tags: [{ name: 'plants' }],
      'x-owner': { team: 'garden' },
    };

    const document = await applyTransforms(service.split(spec, value, 'overrides.yml'));

    expect(document).toMatchObject({
      info: { title: 'Plants', description: 'All plants.' },
      servers: [{ url: 'https://api.example.com' }],
      tags: [{ name: 'plants' }],
      'x-owner': { team: 'garden' },
      paths: spec.paths,
    });
  });

  it('merges a second value into a key the first one made', async () => {
    const first: IJsonObject = { 'x-owner': { team: 'garden' } };
    const second: IJsonObject = { 'x-owner': { contact: 'ops' } };

    const document = await applyTransforms([
      ...service.split(spec, first, 'a.yml'),
      ...service.split(service.merge(spec, first), second, 'b.yml'),
    ]);

    expect(document['x-owner']).toEqual({ team: 'garden', contact: 'ops' });
  });
});
