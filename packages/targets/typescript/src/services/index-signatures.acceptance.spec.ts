import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { type IOutputFile, type IUnwritableShape, UnwritableShapeKind } from '@stainlex/writer-kit';
import { afterAll, describe, expect, it } from 'vitest';

import { createTypescriptModule } from '../typescript.module.js';
import { compileStrictly } from '../test-support/typescript-compile.spec-support.js';

const fixtureRoot = fileURLToPath(
  new URL('../../../../../test/fixtures/sdk-model/index-signatures/', import.meta.url),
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
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-index-signatures-'));

/** One build of the index-signatures fixture: what the writer cannot write, and what it wrote. */
interface IIndexSignatureBuild {
  /** The shapes the writer listed as unwritable. */
  unwritableShapes: readonly IUnwritableShape[];
  /** The written files; none when a shape is unwritable. */
  files: readonly IOutputFile[];
}

afterAll(() => {
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

/**
 * Builds the index-signatures fixture with one of its configs and writes its TypeScript SDK.
 *
 * @param configName - the config's file name.
 * @returns the unwritable shapes and the written files.
 */
async function buildIndexSignatureFixture(
  configName = 'stainless.yml',
): Promise<IIndexSignatureBuild> {
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const configDocument = configModule.configLoaderService.load(
    join(fixtureRoot, configName),
    collector,
  );
  const config = configModule.configValidationService.validate(configDocument, collector);
  const spec = await openapiModule.specLoaderService.load(
    {
      specPaths: [join(fixtureRoot, 'openapi.yml')],
      allowRemoteRefs: false,
      readPaths: [],
      transforms: [],
      configPositions: null,
    },
    collector,
  );
  if (config === null || spec === null) {
    throw new Error('the index-signatures fixture did not load');
  }
  const model = sdkModelBuilderService.build(
    {
      spec,
      configDocument,
      config,
      editions: configModule.editionService.resolve(config, collector, configDocument.positions),
      extensionScanTargets: { enabledTargets: ['typescript'], generatedTargets: ['typescript'] },
      reservedTypeNames: ['Array', 'Record'],
    },
    collector,
  );
  const unwritableShapes = typeScriptWriter.findUnwritableShapes(model);
  return {
    unwritableShapes,
    files: unwritableShapes.length === 0 ? await typeScriptWriter.write(model, context) : [],
  };
}

/** Reads one written file, failing the test when it is missing. */
function readWritten(files: readonly IOutputFile[], path: string): string {
  const found = files.find((file) => file.path === path);
  if (found === undefined) {
    throw new Error(`nothing was written at ${path}`);
  }
  return found.content;
}

/** Builds a caller that assigns values with extra keys to the generated types. */
function buildUsageFile(): IOutputFile {
  return {
    path: 'src/usage.ts',
    content: [
      "import Extras from './index';",
      'import type {',
      '  Audited,',
      '  AuditedNum,',
      '  Derived,',
      '  Open,',
      '  Metadata,',
      '  Tags,',
      '  ThingCreateParams,',
      '  ThingListExtrasResponse,',
      "} from './resources/things';",
      '',
      "const client = new Extras({ apiKey: 'key' });",
      "const metadata: Metadata = { label: null, source: 's', revision: 1, other: 'x' };",
      "const missing: string | number | null | undefined = metadata['other'];",
      "const audited: Audited = { name: 'n', id: 1, free: 'x' };",
      "const extras: ThingListExtrasResponse = { name: 'n', free: 'x' };",
      "const tags: Tags = { a: 'b' };",
      "const derived: Derived = { name: 'n', note: 'x', other: 'y' };",
      "const auditedNum: AuditedNum = { count: 1, id: 2, free: 'x', more: 3 };",
      "const open: Open = { name: 'n', anything: [1] };",
      'const settings: ThingCreateParams.Settings = {',
      "  card: { token: 't' },",
      '  retries: 1,',
      '  note: null,',
      "  other: 'x',",
      '};',
      "void client.things.create({ name: 'n', metadata, settings });",
      'void [missing, audited, extras, tags, derived, auditedNum, open];',
      '',
    ].join('\n'),
  };
}

describe('objects with properties beside additionalProperties (F7, D41)', () => {
  it('writes a model as its properties then one index signature widened over them', async () => {
    const { unwritableShapes, files } = await buildIndexSignatureFixture();
    const things = readWritten(files, 'src/resources/things.ts');

    expect(unwritableShapes).toEqual([]);
    expect(things).toContain(
      [
        '/**',
        ' * Free-form metadata.',
        ' */',
        'export interface Metadata {',
        '  label: string | null;',
        '',
        '  revision?: number;',
        '',
        '  /**',
        '   * Where it came from.',
        '   */',
        '  source?: string;',
        '',
        '  [k: string]: string | number | null | undefined;',
        '}',
      ].join('\n'),
    );
  });

  it('writes a declared map model as an interface of only the signature', async () => {
    const { files } = await buildIndexSignatureFixture();
    const things = readWritten(files, 'src/resources/things.ts');

    expect(things).toContain('export interface Tags {\n  [k: string]: string;\n}');
  });

  it('writes a response with extras as an interface, keeping its descriptions and nested object', async () => {
    const { files } = await buildIndexSignatureFixture();
    const things = readWritten(files, 'src/resources/things.ts');

    expect(things).toContain(
      [
        'export interface ThingCreateResponse {',
        '  /**',
        '   * The thing id.',
        '   */',
        '  id: string;',
        '',
        '  details?: { line: string; [k: string]: number | string };',
        '',
        '  score?: number;',
        '',
        '  [k: string]: string | { line: string; [k: string]: number | string } | number | undefined;',
        '}',
      ].join('\n'),
    );
  });

  it('widens a nested request type over an optional, a nullable and a params-model property', async () => {
    const { files } = await buildIndexSignatureFixture();
    const things = readWritten(files, 'src/resources/things.ts');

    expect(things).toContain(
      [
        '  export interface Settings {',
        '    card: CardParam;',
        '',
        '    note?: string | null;',
        '',
        '    /**',
        '     * How many times to retry.',
        '     */',
        '    retries?: number;',
        '',
        '    [k: string]: string | CardParam | number | null | undefined;',
        '  }',
      ].join('\n'),
    );
  });

  it('keeps the declared extras type when composing, widened over inherited properties', async () => {
    const { unwritableShapes, files } = await buildIndexSignatureFixture();
    const things = readWritten(files, 'src/resources/things.ts');

    expect(unwritableShapes).toEqual([]);
    expect(things).toContain(
      'export interface Audited extends Base {\n  id: number;\n\n  [k: string]: string | number;\n}',
    );
    expect(things).toContain(
      'export interface AuditedNum extends NumBase {\n  id: number;\n\n  [k: string]: string | number;\n}',
    );
    expect(things).toContain(
      'export type ThingListExtrasResponse = Base & {\n  [k: string]: string;\n};',
    );
  });

  it('extends a base with its own index signature, the child index no wider than the base', async () => {
    const { files } = await buildIndexSignatureFixture();
    const things = readWritten(files, 'src/resources/things.ts');

    expect(things).toContain(
      'export interface Derived extends IndexedBase {\n  note: string;\n\n  [k: string]: string;\n}',
    );
    expect(things).toContain('export interface TagChild extends Tags {\n  id: string;\n}');
    expect(things).toContain('export interface PlainChild extends IndexedBase {\n  id: string;\n}');
  });

  it('writes additionalProperties true and {} as unknown, false as none, an inline map as Record', async () => {
    const { files } = await buildIndexSignatureFixture();
    const things = readWritten(files, 'src/resources/things.ts');

    expect(things).toContain(
      'export interface Open {\n  name: string;\n\n  [k: string]: unknown;\n}',
    );
    expect(things).toContain(
      'export interface AnyExtras {\n  name: string;\n\n  [k: string]: unknown;\n}',
    );
    expect(things).toContain('export interface Closed {\n  name: string;\n}');
    expect(things).toContain('export interface Holder {\n  labels: Record<string, string>;\n}');
  });

  it('lists a composed child whose property or extras do not fit its base index, naming the base', async () => {
    const { unwritableShapes, files } = await buildIndexSignatureFixture(
      'contradiction.stainless.yml',
    );
    const describeShape = (specPointer: string, description: string): IUnwritableShape => ({
      kind: UnwritableShapeKind.indexSignatureConflict,
      specPointer,
      configKeyPath: null,
      owner: 'F21 (phase 2)',
      description,
      userPhrase: 'additional properties that conflict with the other properties are not supported',
    });

    expect(files).toEqual([]);
    expect(unwritableShapes).toEqual([
      describeShape(
        '/components/schemas/NumDerived',
        'model NumDerived: its extra properties (number | string) does not fit the index signature [k: string]: string declared by IndexedBase',
      ),
      describeShape(
        '/components/schemas/NumPlainChild',
        'model NumPlainChild: property id (number) does not fit the index signature [k: string]: string declared by IndexedBase',
      ),
      describeShape(
        '/components/schemas/NumTagChild',
        'model NumTagChild: property id (number) does not fit the index signature [k: string]: string declared by Tags',
      ),
      describeShape(
        '/components/schemas/OptDerived',
        'model OptDerived: its extra properties (string | undefined) does not fit the index signature [k: string]: string declared by IndexedBase',
      ),
      describeShape(
        '/components/schemas/OptChild',
        'model OptChild: property id (string | undefined) does not fit the index signature [k: string]: string declared by IndexedBase',
      ),
      describeShape(
        '/components/schemas/UnmergedExtras',
        'model UnmergedExtras: extra properties beside an allOf part no object can merge',
      ),
    ]);
    expect(unwritableShapes.map(({ kind }) => kind)).not.toContain(
      UnwritableShapeKind.intersection,
    );
  });

  it('sends no extra keys in the generated tests', async () => {
    const { files } = await buildIndexSignatureFixture();
    const test = readWritten(files, 'tests/api-resources/things.test.ts');

    expect(test).toContain(
      "metadata: { label: 'label', revision: 0, source: 'source' },\n      settings: { card: { token: 'token' }, note: 'note', retries: 0 },",
    );
  });

  it('compiles strictly and as a plain-strict consumer, with its generated tests and a caller using the extras', async () => {
    const { files } = await buildIndexSignatureFixture();

    expect(compileStrictly([...files, buildUsageFile()], temporaryDirectory, 'extras')).toEqual({
      status: 0,
      output: '',
    });
  }, 30_000);
});
