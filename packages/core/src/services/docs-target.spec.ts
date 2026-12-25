import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { createDocsModule } from '@stainlex/target-docs';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { ITargetBuildInputs } from '../interfaces/i-target-build-inputs.js';
import { buildAcmeTargetInputs } from './acme-model.spec-support.js';
import { buildDocsSite } from './docs-target.spec-support.js';

/** The docs target through the real build wiring, with no SDK target enabled (M20 task 1552). */
describe('the docs target alone', () => {
  let inputs: ITargetBuildInputs;
  let sitePath = '';

  beforeAll(async () => {
    inputs = await buildAcmeTargetInputs();
  });

  beforeEach(() => {
    sitePath = join(mkdtempSync(join(tmpdir(), 'stainlex-docs-target-')), 'docs');
  });

  afterEach(() => {
    rmSync(join(sitePath, '..'), { recursive: true, force: true });
  });

  /** Reads a file of the site. */
  function read(path: string): string {
    return readFileSync(join(sitePath, ...path.split('/')), 'utf8');
  }

  /** Lists every file of the site, with POSIX paths. */
  function listSite(): string[] {
    return readdirSync(sitePath, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name).slice(sitePath.length + 1))
      .map((path) => path.replaceAll('\\', '/'))
      .sort();
  }

  it('writes a whole site for targets.docs with no SDK target, documenting HTTP', async () => {
    const outcome = await buildDocsSite(
      inputs,
      sitePath,
      new DiagnosticCollector(diagnosticCatalogue),
    );

    expect(outcome).toMatchObject({ failedTargets: [], error: null });
    expect(listSite()).toEqual(
      expect.arrayContaining([
        '.prettierignore',
        'astro.config.mjs',
        'package.json',
        'src/content.config.ts',
        'src/content/docs/index.mdx',
        'src/stainlex/README.md',
        'src/stainlex/sdk.json',
        'src/stainlex/stainlex-files.json',
        'tsconfig.json',
      ]),
    );
    expect(JSON.parse(read('src/stainlex/sdk.json'))).toMatchObject({
      name: 'acme',
      docs: { languages: ['http'] },
      snippets: { 'http.curl': expect.any(Object) as object },
    });
  });

  it('writes sdk.json byte-identically for the same model', async () => {
    const collector = new DiagnosticCollector(diagnosticCatalogue);
    await buildDocsSite(inputs, sitePath, collector);
    const firstBuild = listSite().map((path) => [path, read(path)]);

    await buildDocsSite(inputs, sitePath, collector);

    expect(listSite().map((path) => [path, read(path)])).toEqual(firstBuild);
  });

  it("keeps the user's edits on a rebuild", async () => {
    const collector = new DiagnosticCollector(diagnosticCatalogue);
    await buildDocsSite(inputs, sitePath, collector);
    writeFileSync(join(sitePath, 'astro.config.mjs'), 'my config\n');
    writeFileSync(join(sitePath, 'src/content/docs/guide.md'), 'my guide\n');

    const outcome = await buildDocsSite(inputs, sitePath, collector);

    expect(outcome).toMatchObject({ failedTargets: [], error: null });
    expect(read('astro.config.mjs')).toBe('my config\n');
    expect(read('src/content/docs/guide.md')).toBe('my guide\n');
  });

  it('marks every file outside src/stainlex as scaffold', async () => {
    const { docsWriter } = createDocsModule();
    const files = await docsWriter.write(inputs.model, {
      generatorVersion: '0.0.0-test',
      dependencyReleases: new Map(),
      sdkJson: {
        name: 'acme',
        kind: 'spec',
        security_schemes: [],
        resources: {},
        diagnostics: {},
        metadata: {},
        readme: {},
        decls: {},
        snippets: {},
        snippetResponses: {},
        docs: { languages: ['http'] },
      },
    });

    expect(files.length).toBeGreaterThan(8);
    expect(
      files.filter(
        ({ path, scaffold }) => path.startsWith('src/stainlex/') === (scaffold !== undefined),
      ),
    ).toEqual([]);
  });
});
