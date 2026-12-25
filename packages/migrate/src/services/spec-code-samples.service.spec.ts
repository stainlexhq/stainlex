import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  DiagnosticCollector,
  diagnosticCatalogue,
  DiagnosticSeverity,
} from '@stainlex/diagnostics';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSourcePositionsModule, YamlEditService } from '@stainlex/source-positions';
import { afterAll, describe, expect, it } from 'vitest';

import { SpecCodeSamplesService } from './spec-code-samples.service.js';

const { yamlSourceService } = createSourcePositionsModule();
const { specLoaderService } = createOpenapiModule(
  yamlSourceService,
  new NodeRemoteDocumentFetcher(null),
);
const directory = mkdtempSync(join(tmpdir(), 'stainlex-code-samples-'));
const configText = 'organization:\n  name: acme\n';

/** Converts the samples of a spec whose `GET /pets/{id}` operation holds `operationLines`. */
async function convert(
  operationLines: readonly string[],
): Promise<{ text: string; collector: DiagnosticCollector }> {
  const specPath = join(directory, 'openapi.yml');
  writeFileSync(
    specPath,
    [
      'openapi: 3.0.3',
      'info: { title: Pets, version: 1.0.0 }',
      'paths:',
      "  '/pets/{id}':",
      '    get:',
      "      responses: { '204': { description: ok } }",
      ...operationLines.map((line) => `      ${line}`),
      '',
    ].join('\n'),
  );
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const spec = await specLoaderService.load(
    {
      specPaths: [specPath],
      allowRemoteRefs: false,
      readPaths: [],
      transforms: [],
      configPositions: null,
    },
    new DiagnosticCollector(diagnosticCatalogue),
  );
  if (spec === null) {
    throw new Error('the spec did not load');
  }
  const text = new SpecCodeSamplesService(new YamlEditService()).apply(
    spec,
    configText,
    [{ command: 'remove', args: { target: '$.tags' } }],
    collector,
  );
  return { text, collector };
}

describe('SpecCodeSamplesService (user ruling N2)', () => {
  afterAll(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  it('converts one sample per language into a transform after the ones the config holds', async () => {
    const { text, collector } = await convert([
      'x-codeSamples:',
      '  - { lang: Python, label: SDK, source: client.pets.get("1") }',
      '  - { lang: JavaScript, source: await client.pets.get("1") }',
    ]);

    expect(yamlSourceService.parse('stainlex.yml', new TextEncoder().encode(text)).data).toEqual({
      organization: { name: 'acme' },
      openapi: {
        transforms: [
          { command: 'remove', args: { target: '$.tags' } },
          {
            command: 'merge',
            reason: 'Hand-written x-codeSamples, converted once at import',
            args: {
              target: '$.paths["/pets/{id}"].get',
              value: {
                'x-stainless-snippets': {
                  python: 'client.pets.get("1")',
                  typescript: 'await client.pets.get("1")',
                },
              },
            },
          },
        ],
      },
    });
    expect(collector.list()).toHaveLength(1);
    expect(collector.list()[0]).toMatchObject({
      code: 'Import/Guessed',
      severity: DiagnosticSeverity.note,
    });
    expect(collector.list()[0]?.message).toContain(
      '2 hand-written x-codeSamples (python, typescript)',
    );
    expect(collector.list()[0]?.message).toContain('never type-checks');
  });

  it('names each sample it cannot convert, and why', async () => {
    const { text, collector } = await convert([
      'x-stainless-snippets: { go: client.Pets.Get("1") }',
      'x-code-samples:',
      '  - { lang: curl, source: curl https://api.example.com }',
      '  - { lang: go, source: other }',
      '  - { lang: python, source: { $ref: "#/info" } }',
      '  - { source: no language }',
      '  - { lang: python, source: first }',
      '  - { lang: python, source: second }',
    ]);

    expect(text).toContain('python: first');
    expect(text).not.toContain('second');
    expect(text).not.toContain('go:');
    const warning = collector.list().find(({ code }) => code === 'Import/PartialMapping');
    expect(warning?.severity).toBe(DiagnosticSeverity.warning);
    expect(warning?.message).toContain(
      'curl: stainlex reads no hand-written snippet in it (1, first at `get /pets/{id}`)',
    );
    expect(warning?.message).toContain('go: the operation already has a go snippet');
    expect(warning?.message).toContain('python: its source is not text');
    expect(warning?.message).toContain('a sample with no lang: stainlex reads no');
    expect(warning?.message).toContain('python: the operation already has a python snippet');
  });

  it('leaves the config as it is when no operation carries a sample', async () => {
    const { text, collector } = await convert([]);

    expect(text).toBe(configText);
    expect(collector.list()).toEqual([]);
  });
});
