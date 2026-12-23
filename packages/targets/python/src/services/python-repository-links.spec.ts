import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { ISdkModel } from '@stainlex/sdk-model';
import { afterAll, describe, expect, it } from 'vitest';

import { buildFixtureModel } from '../../test/fixture-model.js';
import {
  createTestResourceFileService,
  createTestTypesServices,
} from './python-fixture.spec-support.js';

/** The Honcho fixture: H's pinned spec and config, which set `github_org: plastic-labs`. */
const honchoDirectory = fileURLToPath(
  new URL('../../../../../test/fixtures/openapi/honcho/', import.meta.url),
);

/** H's wrapper docstring links, once on each of its sync and async resources (`H resources/keys.py:33,42,106,115@9be4f05`). */
const honchoRepositoryLinks = [
  '        For more information, see https://www.github.com/plastic-labs/honcho-python-core#accessing-raw-response-data-eg-headers',
  '        For more information, see https://www.github.com/plastic-labs/honcho-python-core#with_streaming_response',
];

const resourceFileService = createTestResourceFileService();
const { modelFileService, pythonLayoutService } = createTestTypesServices();
const scratchDirectories: string[] = [];

afterAll(() => {
  for (const directory of scratchDirectories) {
    rmSync(directory, { recursive: true, force: true });
  }
});

/**
 * Builds the Honcho model from a copy of the fixture whose Python `production_repo` is rewritten.
 *
 * @param productionRepo - the `production_repo` value written for the Python target.
 * @param githubOrgLine - the config's `github_org` line; empty drops it.
 * @returns the SDK model, through the real pipeline with Python enabled.
 */
function buildHonchoModel(
  productionRepo: string,
  githubOrgLine = '  github_org: plastic-labs',
): Promise<ISdkModel> {
  const directory = mkdtempSync(join(tmpdir(), 'stainlex-honcho-'));
  scratchDirectories.push(directory);
  const config = readFileSync(join(honchoDirectory, 'stainless.yml'), 'utf8')
    .replace(
      'production_repo: plastic-labs/honcho-python-core',
      `production_repo: ${productionRepo}`,
    )
    .replace('  github_org: plastic-labs\n', githubOrgLine === '' ? '' : `${githubOrgLine}\n`);
  writeFileSync(join(directory, 'stainless.yml'), config);
  writeFileSync(
    join(directory, 'openapi.json'),
    readFileSync(join(honchoDirectory, 'openapi.json'), 'utf8'),
  );
  return buildFixtureModel(directory, ['python'], 'openapi.json');
}

/**
 * Writes Honcho's `keys` resource module and keeps its repository link lines.
 *
 * @param model - the Honcho SDK model.
 * @returns the module's `For more information` lines, in order.
 */
function writeKeysRepositoryLinks(model: ISdkModel): string[] {
  const location = pythonLayoutService
    .listWrittenResources(model)
    .find((candidate) => candidate.names.join('.') === 'keys');
  if (location === undefined) {
    throw new Error('no keys resource');
  }
  const { content } = resourceFileService.buildResourceFile(
    model,
    location,
    modelFileService.mapModelsByName(model),
  );
  return content.split('\n').filter((line) => line.includes('For more information, see'));
}

describe('the Python repository links under organization.github_org (task 1374, F37)', () => {
  it("writes H's links when production_repo names its organisation", async () => {
    const model = await buildHonchoModel('plastic-labs/honcho-python-core');

    expect(writeKeysRepositoryLinks(model)).toEqual([
      ...honchoRepositoryLinks,
      ...honchoRepositoryLinks,
    ]);
  });

  it('writes the same links when a bare production_repo is filed under github_org (UNCONFIRMED)', async () => {
    const model = await buildHonchoModel('honcho-python-core');

    expect(writeKeysRepositoryLinks(model)).toEqual([
      ...honchoRepositoryLinks,
      ...honchoRepositoryLinks,
    ]);
  });

  it('writes no link from a bare production_repo no organisation files (R44)', async () => {
    const model = await buildHonchoModel('honcho-python-core', '');

    expect(model.pythonTarget?.productionRepo).toBeUndefined();
    expect(writeKeysRepositoryLinks(model)).toEqual([]);
  });
});
