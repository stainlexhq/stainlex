import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { createDocsModule } from '@stainlex/target-docs';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { ITargetBuildInputs } from '../interfaces/i-target-build-inputs.js';
import { buildAcmeTargetInputs } from './acme-model.spec-support.js';
import { buildDocsSite } from './docs-target.spec-support.js';

/** The guard of generated output: M8 task 726's one list of hosted identifiers. */
const hostedIdentifierChecker = fileURLToPath(
  new URL('../../../../tools/check-no-hosted-stainless.mjs', import.meta.url),
);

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

  it('names no @stainless package or hosted host in the whole site', async () => {
    await buildDocsSite(inputs, sitePath, new DiagnosticCollector(diagnosticCatalogue));
    const scan = (): number | null =>
      spawnSync(process.execPath, [hostedIdentifierChecker, '--root', sitePath, '--sdk-output'])
        .status;

    expect(scan()).toBe(0);

    // The control: the guard does read this folder. It reads this file as well, so the name is in two parts.
    const hostedDocs = ['stldocs', 'app'].join('.');
    writeFileSync(join(sitePath, 'src/content/docs/leak.md'), `https://acme.${hostedDocs}`);

    expect(scan()).toBe(1);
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

  it('lists the kept scaffold files in one Note', async () => {
    await buildDocsSite(inputs, sitePath, new DiagnosticCollector(diagnosticCatalogue));
    writeFileSync(join(sitePath, 'astro.config.mjs'), 'my config\n');
    rmSync(join(sitePath, 'src/content/docs/index.mdx'));
    writeFileSync(join(sitePath, 'src/content/docs/index.md'), 'my home\n');
    const collector = new DiagnosticCollector(diagnosticCatalogue);

    await buildDocsSite(inputs, sitePath, collector);

    expect(collector.list()).toEqual([
      expect.objectContaining({
        code: 'Docs/ScaffoldKept',
        severity: 'note',
        target: 'docs',
        message:
          "The docs target kept your own version of 2 scaffold files: 'astro.config.mjs', 'src/content/docs/index.mdx'.",
      }),
    ]);
  });

  it('names a deleted scaffold file in the Note, and how to get it back', async () => {
    await buildDocsSite(inputs, sitePath, new DiagnosticCollector(diagnosticCatalogue));
    writeFileSync(join(sitePath, 'astro.config.mjs'), 'my config\n');
    rmSync(join(sitePath, 'src/content/docs/index.mdx'));
    const collector = new DiagnosticCollector(diagnosticCatalogue);

    await buildDocsSite(inputs, sitePath, collector);

    expect(existsSync(join(sitePath, 'src/content/docs/index.mdx'))).toBe(false);
    expect(collector.list()).toEqual([
      expect.objectContaining({
        code: 'Docs/ScaffoldKept',
        severity: 'note',
        message:
          "The docs target kept your own version of 1 scaffold file: 'astro.config.mjs', and did not bring back 1 scaffold file: 'src/content/docs/index.mdx', which you deleted.",
        fix: 'To get a deleted file back, delete its line from "scaffoldFiles" in stainlex-files.json and build again.',
      }),
    ]);
  });

  it('says nothing on a rebuild of an unchanged scaffold, in any line endings', async () => {
    await buildDocsSite(inputs, sitePath, new DiagnosticCollector(diagnosticCatalogue));
    writeFileSync(join(sitePath, 'tsconfig.json'), read('tsconfig.json').replaceAll('\n', '\r\n'));
    const collector = new DiagnosticCollector(diagnosticCatalogue);

    await buildDocsSite(inputs, sitePath, collector);

    expect(collector.list()).toEqual([]);
  });

  it("warns when the user's package.json is too old for the runtime", async () => {
    await buildDocsSite(inputs, sitePath, new DiagnosticCollector(diagnosticCatalogue));
    writeFileSync(
      join(sitePath, 'package.json'),
      read('package.json').replace(/"astro": "[^"]+"/, '"astro": "^5.0.0"'),
    );
    const collector = new DiagnosticCollector(diagnosticCatalogue);

    await buildDocsSite(inputs, sitePath, collector);

    expect(collector.list().map(({ code, severity }) => [code, severity])).toEqual([
      ['Docs/DependencyOutdated', 'warning'],
      ['Docs/ScaffoldKept', 'note'],
    ]);
  });

  it('sees through a byte order mark in a kept file', async () => {
    await buildDocsSite(inputs, sitePath, new DiagnosticCollector(diagnosticCatalogue));
    writeFileSync(join(sitePath, 'tsconfig.json'), `\uFEFF${read('tsconfig.json')}`);
    writeFileSync(
      join(sitePath, 'package.json'),
      `\uFEFF${read('package.json').replace(/"astro": "[^"]+"/, '"astro": "5.0.0"')}`,
    );
    const collector = new DiagnosticCollector(diagnosticCatalogue);

    await buildDocsSite(inputs, sitePath, collector);

    expect(collector.list().map(({ code, message }) => [code, message])).toEqual([
      ['Docs/DependencyOutdated', expect.stringContaining('astro 5.0.0 (needs')],
      [
        'Docs/ScaffoldKept',
        "The docs target kept your own version of 1 scaffold file: 'package.json'.",
      ],
    ]);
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
