import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { IJsonObject, ITransformConfig } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import {
  createOpenapiModule,
  type ISpecDocument,
  NodeRemoteDocumentFetcher,
} from '@stainlex/openapi';
import type { ISdkModel } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { createOpenApiModule } from '@stainlex/target-openapi';
import type { IOutputFile } from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildAcmeTargetInputs } from './acme-model.spec-support.js';
import { buildOpenApiTarget, copyAcmeWorkspace } from './openapi-target.spec-support.js';

const fixturesDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/openapi/', import.meta.url),
);
const { yamlSourceService } = createSourcePositionsModule();
const { specLoaderService } = createOpenapiModule(
  yamlSourceService,
  new NodeRemoteDocumentFetcher(null),
);

/** Loads one spec fixture through the real loader. */
async function loadSpec(
  path: string,
  transforms: readonly ITransformConfig[],
): Promise<ISpecDocument> {
  const spec = await specLoaderService.load(
    {
      specPaths: [join(fixturesDirectory, path)],
      allowRemoteRefs: false,
      readPaths: [],
      transforms,
      configPositions: null,
    },
    new DiagnosticCollector(diagnosticCatalogue),
  );
  if (spec === null) {
    throw new Error(`the ${path} fixture did not load`);
  }
  return spec;
}

/** Writes the spec with nothing applied and with its transforms, each as YAML and as JSON. */
async function publish(spec: ISpecDocument, model: ISdkModel): Promise<readonly IOutputFile[]> {
  const [sourceFile, ...otherFiles] = spec.sourceFiles;
  const names = ['plain.yml', 'plain.json', 'transformed.yml', 'transformed.json'];
  return createOpenApiModule().openApiWriter.write(
    {
      ...model,
      openapiPublication: {
        sourceDocument:
          sourceFile === undefined || otherFiles.length > 0
            ? null
            : { path: sourceFile.path, text: new TextDecoder().decode(sourceFile.rawBytes) },
        untransformedDocument: spec.untransformedDocument,
        transformedDocument: spec.bundledDocument,
        exactNumbers: [],
        files: names.map((fileName) => ({
          fileName,
          hasTransforms: fileName.startsWith('transformed'),
          hasCodeSamples: false,
        })),
        hasTransforms: true,
        codeSamples: null,
      },
    },
    { generatorVersion: '0.0.0-test', dependencyReleases: new Map(), sdkJson: null },
  );
}

/** Reads a published file back as the spec loader reads a spec. */
function readBack(files: readonly IOutputFile[], path: string): unknown {
  const content = files.find((file) => file.path === path)?.content ?? '';
  return yamlSourceService.parse(path, new TextEncoder().encode(content)).data;
}

/** The acme M0 operations the SDK has a method for, in spec order. */
const configuredEndpoints = ['get /accounts/{account_id}', 'post /accounts'];

/** Lists the operations with samples, each with its `x-codeSamples`. */
function listSamples(
  document: IJsonObject,
): Array<[string, ReadonlyArray<Record<string, string>>]> {
  const paths = document.paths as Record<string, Record<string, IJsonObject>>;
  return Object.entries(paths).flatMap(([path, item]) =>
    Object.entries(item).flatMap(([method, operation]) =>
      operation['x-codeSamples'] === undefined
        ? []
        : [
            [
              `${method} ${path}`,
              operation['x-codeSamples'] as unknown as ReadonlyArray<Record<string, string>>,
            ] as [string, ReadonlyArray<Record<string, string>>],
          ],
    ),
  );
}

/** The document without any `x-codeSamples`. */
function removeSamples(document: IJsonObject): unknown {
  return JSON.parse(
    JSON.stringify(document, (key, value: unknown) =>
      key === 'x-codeSamples' ? undefined : value,
    ),
  );
}

/** The OpenAPI target over real specs and through the real build wiring (F32, F36; M20 tasks 1556 and 1557). */
describe('the OpenAPI target', () => {
  let model: ISdkModel;
  let directory = '';

  beforeAll(async () => {
    model = (await buildAcmeTargetInputs()).model;
    directory = mkdtempSync(join(tmpdir(), 'stainlex-openapi-target-'));
  });

  afterAll(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  it.each([
    'spotify/openapi.yml',
    'honcho/openapi.json',
    'petstore-v3/openapi.json',
    'petstore-swagger2/swagger.json',
    'multi-file/root.yaml',
  ])('keeps every value of %s through YAML and JSON', async (path) => {
    const spec = await loadSpec(path, [
      {
        command: 'merge',
        args: { target: '$.info', value: { 'x-merged': ['on', 'no'], 'x-gone': 1 } },
      },
      { command: 'remove', args: { target: '$.info', keys: ['x-gone'] } },
      { command: 'remove', args: { target: '$.paths.*.*.description' } },
      { command: 'copy', args: { from: '$.info', to: '$.x-copied' } },
    ]);
    const isOneFile = spec.sourceFiles.length === 1;
    const input = isOneFile
      ? yamlSourceService.parse(path, spec.sourceFiles[0]?.rawBytes ?? new Uint8Array()).data
      : spec.untransformedDocument;

    const files = await publish(spec, model);

    expect(spec.bundledDocument).toHaveProperty('x-copied');
    expect(readBack(files, 'plain.yml')).toEqual(input);
    expect(readBack(files, 'plain.json')).toEqual(input);
    expect(readBack(files, 'transformed.yml')).toEqual(spec.bundledDocument);
    expect(readBack(files, 'transformed.json')).toEqual(spec.bundledDocument);
  });

  it('changes under 1 in 50 lines of a spec of 7,500 for one added key', async () => {
    const spec = await loadSpec('spotify/openapi.yml', [
      { command: 'merge', args: { target: '$.info', value: { 'x-added': 1 } } },
    ]);
    const input = new TextDecoder().decode(spec.sourceFiles[0]?.rawBytes).split('\n');
    const files = await publish(spec, model);
    const output = files.find(({ path }) => path === 'transformed.yml')?.content.split('\n') ?? [];
    const inputLines = new Set(input);
    const newLines = output.filter((line) => !inputLines.has(line));

    // The other new lines are texts the input wraps, which the YAML writer puts on one line.
    expect(newLines).toContain('  x-added: 1');
    expect(newLines.length).toBeLessThan(input.length / 50);
  });

  it('writes the default files of a real build, the input byte for byte, and the same twice', async () => {
    const workspace = join(directory, 'workspace');
    copyAcmeWorkspace(workspace, [
      '  python: { package_name: acme }',
      '  openapi: {}',
      'openapi:',
      '  transforms:',
      '    - { command: merge, args: { target: $.info, value: { x-merged: true } } }',
      '  code_samples: mintlify',
    ]);
    const inputs = await buildAcmeTargetInputs(workspace);
    const collector = new DiagnosticCollector(diagnosticCatalogue);
    const readAll = (outputPath: string): Array<[string, string]> =>
      readdirSync(outputPath).map((name) => [name, readFileSync(join(outputPath, name), 'latin1')]);

    const outcome = await buildOpenApiTarget(inputs, join(directory, 'one'), collector);
    await buildOpenApiTarget(inputs, join(directory, 'two'), collector);

    expect(outcome).toMatchObject({ failedTargets: [], error: null });
    const written = readAll(join(directory, 'one'));
    expect(written.map(([name]) => name).sort()).toEqual([
      'openapi.with-code-samples.yml',
      'openapi.with-transforms.yml',
      'openapi.yml',
    ]);
    expect(new Map(written).get('openapi.yml')).toBe(
      readFileSync(join(workspace, 'openapi.yml'), 'latin1'),
    );
    expect(new Map(written).get('openapi.with-transforms.yml')).toContain('x-merged: true');
    expect(readAll(join(directory, 'two'))).toEqual(written);
    expect(collector.list()).toEqual([]);

    const sampled = readBack(
      written.map(([path, content]) => ({
        path,
        content: Buffer.from(content, 'latin1').toString('utf8'),
      })),
      'openapi.with-code-samples.yml',
    ) as IJsonObject;
    const samples = listSamples(sampled);
    expect(
      samples.map(([endpoint, entries]) => [endpoint, entries.map(({ lang }) => lang)]),
    ).toEqual(configuredEndpoints.map((endpoint) => [endpoint, ['JavaScript', 'Python']]));
    expect(removeSamples(sampled)).toEqual(inputs.spec.untransformedDocument);
    for (const { source } of samples.flatMap(([, entries]) => entries)) {
      expect(source).toMatch(/ACME_API_KEY/);
    }
  });

  it('turns a hand-written snippet into the one sample of its language', async () => {
    const workspace = join(directory, 'hand-written');
    const mine = 'client.accounts.create()  # mine';
    copyAcmeWorkspace(workspace, [
      '  python: { package_name: acme }',
      '  openapi: { options: { files: { docs.json: { with: [code-samples, transforms] } } } }',
      'openapi:',
      '  transforms:',
      '    - command: merge',
      '      args:',
      '        target: $.paths["/accounts"].post',
      `        value: { x-codeSamples: [{ lang: Python, source: "${mine}" }], x-stainless-snippets: { python: "${mine}" } }`,
      '  code_samples: { mintlify: true, stainless: true, readme: false }',
      '  code_sample_languages: { curl: true, typescript: false }',
    ]);
    const outputPath = join(directory, 'hand-written-output');

    await buildOpenApiTarget(
      await buildAcmeTargetInputs(workspace),
      outputPath,
      new DiagnosticCollector(diagnosticCatalogue),
    );

    expect(readdirSync(outputPath)).toEqual(['docs.json']);
    expect(JSON.parse(readFileSync(join(outputPath, 'docs.json'), 'utf8'))).toMatchObject({
      paths: {
        '/accounts': {
          post: {
            'x-codeSamples': [
              { lang: 'Python', source: mine },
              { lang: 'Shell', source: expect.stringContaining('curl') as string },
            ],
            'x-stainless-snippets': {
              python: mine,
              curl: expect.stringContaining('curl') as string,
            },
          },
        },
      },
    });
  });

  it('writes a hand-written node snippet as the x-codeSamples entry of the TypeScript SDK', async () => {
    const workspace = join(directory, 'node-snippet');
    copyAcmeWorkspace(workspace, [
      '  openapi: { options: { files: { docs.json: { with: [code-samples, transforms] } } } }',
      'openapi:',
      '  transforms:',
      '    - command: merge',
      '      args:',
      '        target: $.paths["/accounts"].post',
      '        value: { x-stainless-snippets: { node: "// node mine" } }',
      '  code_samples: mintlify',
    ]);
    const outputPath = join(directory, 'node-snippet-output');

    await buildOpenApiTarget(
      await buildAcmeTargetInputs(workspace),
      outputPath,
      new DiagnosticCollector(diagnosticCatalogue),
    );

    expect(JSON.parse(readFileSync(join(outputPath, 'docs.json'), 'utf8'))).toMatchObject({
      paths: {
        '/accounts': {
          post: { 'x-codeSamples': [{ lang: 'JavaScript', source: '// node mine' }] },
        },
      },
    });
  });

  it('publishes a spec of 2,000 operations in time that grows in a straight line', async () => {
    const measure = async (count: number): Promise<number> => {
      const paths = Object.fromEntries(
        Array.from({ length: count }, (_, index) => [
          `/pets/${String(index)}`,
          { get: { summary: 'on', responses: { 200: { description: 'one\ntwo' } } } },
        ]),
      );
      const document = { openapi: '3.1.0', paths };
      const startedAt = performance.now();
      await createOpenApiModule().openApiWriter.write(
        {
          ...model,
          openapiPublication: {
            sourceDocument: { path: 'openapi.json', text: JSON.stringify(document) },
            untransformedDocument: document,
            transformedDocument: { ...document, 'x-added': true },
            exactNumbers: [],
            files: [],
            hasTransforms: true,
            codeSamples: null,
          },
        },
        { generatorVersion: '0.0.0-test', dependencyReleases: new Map(), sdkJson: null },
      );
      return performance.now() - startedAt;
    };
    await measure(500);
    const smallMs = await measure(500);

    // Four times the operations: 16 times the time would be a loop within a loop.
    expect(await measure(2_000)).toBeLessThan(Math.max(smallMs, 20) * 10);
  });
});
