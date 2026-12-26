import { createHash } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { SpecPointerService } from '@stainlex/openapi';
import { type ISdkModel, ModelNamingService } from '@stainlex/sdk-model';
import type { ILanguageProfile } from '@stainlex/writer-kit';
import { describe, expect, it } from 'vitest';

import { createGoModule } from '../../../targets/go/src/test-support/readme-pipeline.spec-support.js';
import {
  buildFixtureModel,
  createTestPythonModule,
} from '../../../targets/python/src/test-support/readme-pipeline.spec-support.js';
import { createTypeScriptWriter } from '../../../targets/typescript/src/test-support/sdk-pipeline.spec-support.js';
import { resolveFixtureConfigPath } from '../../../../test/support/fixture-config-path.mjs';
import { createArtefactsModule } from '../artefacts.module.js';

const repositoryRoot = fileURLToPath(new URL('../../../../', import.meta.url));

/** Whether a directory holds a fixture this spec builds: a config and an `openapi.yml`. */
function isFixtureDirectory(directory: string): boolean {
  const fixtureRoot = join(repositoryRoot, directory);
  return (
    existsSync(resolveFixtureConfigPath(fixtureRoot)) &&
    existsSync(join(fixtureRoot, 'openapi.yml'))
  );
}

/** Lists the fixture directories under a folder, sorted by name. */
function listFixtureDirectories(folder: string): string[] {
  return readdirSync(join(repositoryRoot, folder), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => `${folder}/${entry.name}`)
    .filter(isFixtureDirectory)
    .sort();
}

/** Every fixture whose README and `api.md` are hashed: the determinism list's, the Python target's and the conformance ones. */
const fixtureDirectories = [
  ...[
    'acme/m0',
    'acme/m1',
    'readme',
    'readme-targets',
    'endpoints-30',
    'determinism/python',
    'determinism/go',
  ]
    .map((name) => `test/fixtures/${name}`)
    .filter(isFixtureDirectory),
  ...listFixtureDirectories('test/fixtures/target-python'),
  ...listFixtureDirectories('packages/conformance/fixtures'),
];

const namingService = new ModelNamingService();
const languageProfiles: readonly ILanguageProfile[] = [
  createTypeScriptWriter(namingService).languageProfile,
  createTestPythonModule().pythonWriter.languageProfile,
  createGoModule(namingService).goWriter.languageProfile,
];

/** Hashes a file's content, so the snapshot stays small. */
function hashContent(content: string): string {
  return createHash('sha256').update(content).digest('hex');
}

/**
 * Writes a fixture's README and `api.md` with one target's profile and hashes them, or names the
 * exception the writing raised.
 *
 * @returns the hashes, or `null` when the model names no package for the target.
 */
function hashArtefacts(model: ISdkModel, profile: ILanguageProfile): string | null {
  if (!model.targetPackages.some(({ target }) => target === profile.target)) {
    return null;
  }
  const { readmeFileService, apiMdFileService } = createArtefactsModule(
    profile,
    new SpecPointerService(),
  );
  try {
    const readme = readmeFileService.build(model).content;
    const apiMd = apiMdFileService.build(model).content;
    return `${hashContent(readme)} ${hashContent(apiMd)}`;
  } catch (error) {
    return `throws ${error instanceof Error ? error.constructor.name : 'a non-error'}`;
  }
}

describe('README and api.md bytes across the call builder move (M8 task 714)', () => {
  it('writes the same README bytes for every fixture', async () => {
    const hashes: Record<string, string> = {};
    for (const directory of fixtureDirectories) {
      const model = await buildFixtureModel(
        join(repositoryRoot, directory),
        languageProfiles.map(({ target }) => target),
      );
      for (const profile of languageProfiles) {
        const hash = hashArtefacts(model, profile);
        if (hash !== null) {
          hashes[`${profile.target} ${directory}`] = hash;
        }
      }
    }

    expect(Object.keys(hashes).length).toBeGreaterThan(fixtureDirectories.length);
    expect(hashes).toMatchSnapshot();
  }, 900_000);
});
