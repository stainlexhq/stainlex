import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { ITransformConfig } from '@stainlex/config';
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
  return createOpenApiModule().openApiWriter.write({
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
  });
}

/** Reads a published file back as the spec loader reads a spec. */
function readBack(files: readonly IOutputFile[], path: string): unknown {
  const content = files.find((file) => file.path === path)?.content ?? '';
  return yamlSourceService.parse(path, new TextEncoder().encode(content)).data;
}

/** The OpenAPI target over real specs and through the real build wiring (F32, M20 task 1556). */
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
  });
});
