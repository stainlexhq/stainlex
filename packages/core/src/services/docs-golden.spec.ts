import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { docsFixtureNames } from '../../../../test/support/determinism-fixtures.mjs';
import type { ITreeManifest } from '../../../../test/support/interfaces/i-determinism-manifest.js';
import { buildTreeManifest, listFiles } from '../../../../test/support/tree-manifest.mjs';
import { buildAcmeTargetInputs } from './acme-model.spec-support.js';
import { sdkJsonGoldenLimitBytes, summarizeSdkJson } from './docs-golden.spec-support.js';
import { buildDocsSiteOfSdks } from './docs-target.spec-support.js';

/** The repository root, from `src/services/`. */
const repositoryRoot = fileURLToPath(new URL('../../../../', import.meta.url));

/** The folder stainlex owns, and the generated files in it that are no part of the runtime. */
const ownedPath = 'src/stainlex/';
const sdkJsonPath = `${ownedPath}sdk.json`;
const generatedPaths = [sdkJsonPath, `${ownedPath}README.md`, `${ownedPath}stainlex-files.json`];

/**
 * The generated docs tree of each docs fixture (M20 task 1563, F45 acceptance 4): the scaffold and `sdk.json` against
 * `test/fixtures/docs/<fixture>/golden/`, the runtime by hash against its source.
 *
 * To rewrite the goldens after a change that is meant, run this file with `-u` and read the diff. A golden of a file
 * that is written no more is deleted by hand, and new ones pass on the second run.
 */
describe.each(docsFixtureNames)('the generated docs tree of %s', (name) => {
  const scratchRoot = mkdtempSync(join(tmpdir(), 'stainlex-docs-golden-'));
  const fixturePath = join(repositoryRoot, 'test/fixtures/docs', name);
  const goldenPath = join(fixturePath, 'golden');
  const sitePath = join(scratchRoot, 'first');
  let site: ITreeManifest;

  /** Builds the site from the config and the spec up, as a separate `stainlex build` does. */
  async function build(path: string): Promise<ITreeManifest> {
    const outcome = await buildDocsSiteOfSdks(
      await buildAcmeTargetInputs(fixturePath),
      path,
      new DiagnosticCollector(diagnosticCatalogue),
    );
    expect(outcome).toMatchObject({ failedTargets: [], error: null });
    return buildTreeManifest(path);
  }

  beforeAll(async () => {
    site = await build(sitePath);
  });

  afterAll(() => {
    rmSync(scratchRoot, { recursive: true, force: true });
  });

  it('matches the docs golden for its scaffold and sdk.json', async () => {
    const sdkJsonText = readFileSync(join(sitePath, sdkJsonPath), 'utf8');
    const scaffoldPaths = Object.keys(site.files).filter((path) => !path.startsWith(ownedPath));
    const goldens = new Map(
      scaffoldPaths.map((path) => [path, readFileSync(join(sitePath, path), 'utf8')]),
    );
    if (Buffer.byteLength(sdkJsonText) > sdkJsonGoldenLimitBytes) {
      goldens.set(`${ownedPath}sdk.json.summary.txt`, summarizeSdkJson(sdkJsonText));
    } else {
      goldens.set(sdkJsonPath, sdkJsonText);
    }

    for (const [path, text] of goldens) {
      expect(text, path).not.toContain('\r');
      await expect(text, path).toMatchFileSnapshot(join(goldenPath, path));
    }
    expect(listFiles(goldenPath)).toEqual([...goldens.keys()].sort());
  });

  it('holds the docs runtime unchanged, and nothing else beside sdk.json', () => {
    const { files: runtime } = buildTreeManifest(
      join(repositoryRoot, 'packages/targets/docs/runtime'),
    );
    const expected = Object.entries(runtime)
      .filter(([path]) => path !== '.gitkeep')
      .map(([path, hash]) => [`${ownedPath}${path}`, hash]);

    expect(
      Object.entries(site.files).filter(
        ([path]) => path.startsWith(ownedPath) && !generatedPaths.includes(path),
      ),
    ).toEqual(expected);
    expect(Object.keys(site.files)).toEqual(expect.arrayContaining(generatedPaths));
  });

  it('is byte-identical in a second build', async () => {
    expect(await build(join(scratchRoot, 'second'))).toEqual(site);
  });
});
