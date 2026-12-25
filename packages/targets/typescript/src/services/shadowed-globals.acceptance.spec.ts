import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue, type IDiagnostic } from '@stainlex/diagnostics';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import type { IOutputFile } from '@stainlex/writer-kit';
import { afterAll, describe, expect, it } from 'vitest';

import { createTypescriptModule } from '../typescript.module.js';
import { compileStrictly } from '../test-support/typescript-compile.spec-support.js';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../../test/fixtures/acme/m1/shadowing/', import.meta.url),
);
const context = { generatorVersion: '0.0.0-test', sdkJson: null, dependencyReleases: new Map() };
const { yamlSourceService } = createSourcePositionsModule();
const configModule = createConfigModule(yamlSourceService);
const openapiModule = createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null));
const { sdkModelBuilderService, modelNamingService } = createSdkModelModule(
  openapiModule,
  configModule,
);
const { typeScriptWriter } = createTypescriptModule(modelNamingService);
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-shadowed-globals-'));

/** One build of the shadowing fixture: the written files and every finding. */
interface IShadowingBuild {
  files: readonly IOutputFile[];
  diagnostics: readonly IDiagnostic[];
}

afterAll(() => {
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

/**
 * Builds the shadowing fixture through the real pipeline, against the writer's own reserved names,
 * and writes its TypeScript SDK.
 *
 * @returns the written files and the findings.
 */
async function buildFixture(): Promise<IShadowingBuild> {
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const configDocument = configModule.configLoaderService.load(
    join(fixtureDirectory, 'stainless.yml'),
    collector,
  );
  const config = configModule.configValidationService.validate(configDocument, collector);
  const spec = await openapiModule.specLoaderService.load(
    {
      specPaths: [join(fixtureDirectory, 'openapi.yaml')],
      allowRemoteRefs: false,
      readPaths: [],
      transforms: [],
      configPositions: null,
    },
    collector,
  );
  if (config === null || spec === null) {
    throw new Error('the shadowing fixture did not load');
  }
  const model = sdkModelBuilderService.build(
    {
      spec,
      configDocument,
      config,
      editions: configModule.editionService.resolve(config, collector, configDocument.positions),
      extensionScanTargets: { enabledTargets: ['typescript'], generatedTargets: ['typescript'] },
      reservedTypeNames: typeScriptWriter.reservedTypeNames,
    },
    collector,
  );
  return { files: await typeScriptWriter.write(model, context), diagnostics: collector.list() };
}

/**
 * Finds one output file by path.
 *
 * @param files - the writer's output.
 * @param path - the POSIX path to find.
 * @returns the file's content.
 */
function contentOf(files: readonly IOutputFile[], path: string): string {
  const file = files.find((candidate) => candidate.path === path);
  if (file === undefined) {
    throw new Error(`${path} was not written`);
  }
  return file.content;
}

describe('declared models named like a reserved global (D46, ruling R11)', () => {
  it('reports the names its output writes unqualified in members', () => {
    expect(typeScriptWriter.reservedTypeNames).toEqual([
      'Array',
      'Errors',
      'JSONLDecoder',
      'Record',
      'Stream',
    ]);
  });

  it('keeps a declared Record and Array model named as declared, with no collision', async () => {
    const { files, diagnostics } = await buildFixture();

    expect(diagnostics.filter(({ code }) => code === 'Name/Collision')).toEqual([]);
    expect(contentOf(files, 'src/resources/records.ts')).toContain('export interface Record {');
    expect(contentOf(files, 'src/resources/arrays.ts')).toContain('export interface Array {');
  });

  it('writes the built-in Record as globalThis.Record in the file that declares a Record model', async () => {
    const { files } = await buildFixture();
    const records = contentOf(files, 'src/resources/records.ts');

    expect(records).toContain('labels?: globalThis.Record<string, string>;');
    expect(records).not.toMatch(/[^.]Record<string/);
  });

  it('writes globalThis.Record in a file that imports the declared Record from another resource', async () => {
    const { files } = await buildFixture();
    const notes = contentOf(files, 'src/resources/notes.ts');

    expect(notes).toContain("import type { Record, RecordParam } from './records';");
    expect(notes).toContain('labels?: globalThis.Record<string, string>;');
    expect(notes).toContain('record?: RecordParam;');
    expect(notes).toContain('tags?: globalThis.Array<string>;');
    expect(notes).not.toMatch(/[^.]Record<string/);
    expect(notes).not.toMatch(/[^.]Array<string/);
  });

  it('writes an array of strings as globalThis.Array beside a declared Array model', async () => {
    const { files } = await buildFixture();
    const arrays = contentOf(files, 'src/resources/arrays.ts');

    expect(arrays).toContain('values?: globalThis.Array<string>;');
    expect(arrays).toContain('tags?: globalThis.Array<string>;');
    expect(arrays).not.toMatch(/[^.]Array<string/);
  });

  it('compiles for a plain strict consumer and under the SDK flags', async () => {
    const { files } = await buildFixture();

    expect(compileStrictly(files, temporaryDirectory)).toEqual({ status: 0, output: '' });
  });
});
