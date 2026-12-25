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
  new URL('../../../../../test/fixtures/sdk-model/', import.meta.url),
);
const { yamlSourceService } = createSourcePositionsModule();
const configModule = createConfigModule(yamlSourceService);
const openapiModule = createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null));
const { sdkModelBuilderService, modelNamingService } = createSdkModelModule(
  openapiModule,
  configModule,
);
const { typeScriptWriter } = createTypescriptModule(modelNamingService);
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-test-values-'));

/** One build of a test-values fixture: what the writer cannot write, and what it wrote. */
interface ITestValuesBuild {
  /** The shapes the writer listed as unwritable. */
  unwritableShapes: readonly IUnwritableShape[];
  /** The written files; none when a shape is unwritable, because core writes no such target. */
  files: readonly IOutputFile[];
}

afterAll(() => {
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

/**
 * Builds a fixture of the `sdk-model` fixtures and writes its TypeScript SDK.
 *
 * @param directory - the fixture's directory under `sdk-model`.
 * @returns the unwritable shapes and the written files.
 */
async function buildFixture(directory: string): Promise<ITestValuesBuild> {
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const configDocument = configModule.configLoaderService.load(
    join(fixtureRoot, directory, 'stainless.yml'),
    collector,
  );
  const config = configModule.configValidationService.validate(configDocument, collector);
  const spec = await openapiModule.specLoaderService.load(
    {
      specPaths: [join(fixtureRoot, directory, 'openapi.yml')],
      allowRemoteRefs: false,
      readPaths: [],
      transforms: [],
      configPositions: null,
    },
    collector,
  );
  if (config === null || spec === null) {
    throw new Error(`the ${directory} fixture did not load`);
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
    files:
      unwritableShapes.length === 0
        ? await typeScriptWriter.write(model, {
            generatorVersion: '0.0.0-test',
            sdkJson: null,
            dependencyReleases: new Map(),
          })
        : [],
  };
}

describe('test values that respect the spec (F35, D41)', () => {
  it('sends values that satisfy each parameter’s format, bounds, lengths, pattern and item count, and the test compiles', async () => {
    const { unwritableShapes, files } = await buildFixture('test-values');
    const test = files.find((file) => file.path === 'tests/api-resources/items.test.ts')?.content;

    expect(unwritableShapes).toEqual([]);
    expect(test).toContain(
      [
        "address: '192.0.2.1',",
        "address6: '2001:db8::1',",
        "at: '2024-01-01T00:00:00Z',",
        "blob: 'AAAAAAAA',",
        "code: 'AAA-0000',",
        "composed: 'user@example.com',",
        "composed_list: ['composed_list'],",
        "contact: 'user@example.com',",
        "host: 'example.com',",
        "ident: '00000000-0000-4000-8000-000000000000',",
        "label: 'labelx',",
        'limit: 1,',
        'nothing: [],',
        'offset: 1,',
        'ratio: 0.5,',
        "since: '2024-01-01',",
        "site: 'https://example.com',",
        "slug: 'aaaaaaaa',",
        "tags: ['tags', 'tags'],",
      ]
        .map((line) => `      ${line}`)
        .join('\n'),
    );
    expect(test).toContain("client.items.retrieve('AAAA')");
    expect(compileStrictly(files, temporaryDirectory, 'testvalues')).toEqual({
      status: 0,
      output: '',
    });
  });

  it('refuses, as testValue owned by F35, each parameter and model property that no value satisfies', async () => {
    const { unwritableShapes, files } = await buildFixture('refused-test-values');
    const refused = (specPointer: string, description: string, name: string): IUnwritableShape => ({
      kind: UnwritableShapeKind.testValue,
      specPointer,
      configKeyPath: null,
      owner: 'F35 (phase 2)',
      description: `${description}, so no test value satisfies the spec`,
      userPhrase: `the spec allows no test value for a field (\`${name}\`)`,
    });
    const patternReason =
      'a string whose pattern ^(?=b)a$ holds a lookaround or a construct the generator writes no value for';

    expect(unwritableShapes).toEqual([
      refused(
        '/paths/~1items/get/parameters/2',
        'parameter crossed_bounds of method items.list: crossed_bounds is a schema of type integer whose bounds leave no value a test can send',
        'crossed_bounds',
      ),
      refused(
        '/paths/~1items/get/parameters/1',
        'parameter crossed_lengths of method items.list: crossed_lengths is a schema of type string whose bounds leave no value a test can send',
        'crossed_lengths',
      ),
      {
        kind: UnwritableShapeKind.unsatisfiableComposition,
        specPointer: '/paths/~1items/get/parameters/5',
        configKeyPath: null,
        owner: 'F35 (phase 2)',
        description:
          'parameter crossed_unions of method items.list: its parts are not all objects, lists or scalars, so no test value satisfies every part',
        userPhrase: 'an allOf asks for values no one test value satisfies',
      },
      {
        kind: UnwritableShapeKind.unsatisfiableComposition,
        specPointer: '/paths/~1items/get/parameters/3',
        configKeyPath: null,
        owner: 'F35 (phase 2)',
        description:
          "parameter disjoint_lists of method items.list: its list parts' items conflict: its enums and constants share no value, so no test value satisfies every part",
        userPhrase: 'an allOf asks for values no one test value satisfies',
      },
      {
        kind: UnwritableShapeKind.unsatisfiableComposition,
        specPointer: '/paths/~1items/get/parameters/4',
        configKeyPath: null,
        owner: 'F35 (phase 2)',
        description:
          'parameter list_with_fields of method items.list: a list is composed with own properties, so no test value satisfies every part',
        userPhrase: 'an allOf asks for values no one test value satisfies',
      },
      refused(
        '/paths/~1items/get/parameters/0',
        'parameter lookahead of method items.list: lookahead is a string whose pattern ^(?=.*\\d)[a-z0-9]+$ holds a lookaround or a construct the generator writes no value for',
        'lookahead',
      ),
      refused(
        '/paths/~1items/post/requestBody/content/application~1json/schema/properties/code',
        `parameter code of method items.create: code is ${patternReason}`,
        'code',
      ),
    ]);
    expect(files).toEqual([]);
  });

  it('fills a group whose child nodes nest through a union with a leaf, never with the property name (T10)', async () => {
    const { unwritableShapes, files } = await buildFixture('recursive-union-test-values');
    const test = files.find((file) => file.path === 'tests/api-resources/filters.test.ts')?.content;

    expect(unwritableShapes).toEqual([]);
    expect(test).toContain(
      "filters: [{ kind: 'group', filters: [{ key: 'key', kind: 'filter' }] }]",
    );
    expect(test).not.toContain("filters: ['filters']");
    expect(test).not.toContain("'filters'");
  });
});

describe('an allOf of two group-or-leaf unions, one of them recursive (D5 fix round, live-tail)', () => {
  it('never merges a group variant with a leaf variant, whose kind constants conflict, and the test compiles', async () => {
    const { unwritableShapes, files } = await buildFixture('recursive-intersection-test-values');
    const test = files.find((file) => file.path === 'tests/api-resources/tail.test.ts')?.content;

    expect(unwritableShapes).toEqual([]);
    expect(test).not.toMatch(/kind: 'group',[^{}]*key: 'key'/);
    expect(compileStrictly(files, temporaryDirectory, 'acme')).toEqual({ status: 0, output: '' });
  });
});

describe('keywords beside a lone allOf or a union of shared types, under normalizer V2 (T2, D2 I4)', () => {
  it('requires the sibling required names of a shared type or a declared model variant, and keeps their types', async () => {
    const { unwritableShapes, files } = await buildFixture('sibling-required-v2');
    const test = files.find((file) => file.path === 'tests/api-resources/posts.test.ts')?.content;
    const resource = files.find((file) => file.path === 'src/resources/posts.ts')?.content;

    expect(unwritableShapes).toEqual([]);
    // ByHost requires host, so `{ url }` matches ByURL alone and the test is not skipped (U1, D4).
    expect(test).toContain(
      "await client.posts.create({ posts: [{ title: 'title' }], target: { url: 'url' } });",
    );
    expect(resource).toContain('posts: Array<Post>;');
    expect(resource).toContain('target: ByHost | ByURL;');
  });
});

describe('a declared model that is a lone allOf of another model with a required beside it (D2 N1)', () => {
  it.each(['alias-required-v1', 'alias-required-v2'])(
    '%s: stays the alias D56 writes, its use nullable when the schema is, and its test value fills the required names',
    async (directory) => {
      const { unwritableShapes, files } = await buildFixture(directory);
      const resource = files.find((file) => file.path === 'src/resources/posts.ts')?.content;
      const test = files.find((file) => file.path === 'tests/api-resources/posts.test.ts')?.content;

      expect(unwritableShapes).toEqual([]);
      expect(resource).toContain('export type CreatePost = Post;');
      // Task ants5: a nullable component is declared without null, and its use takes it (AN, H).
      expect(resource).toContain('export type NullablePost = Post;');
      expect(resource).toContain('maybe: NullablePost | null;');
      expect(test).toContain(
        "await client.posts.create({ maybe: { note: 'note' }, post: { title: 'title' } });",
      );
    },
  );

  it('still refuses two such models that alias each other as aliasCycle', async () => {
    const { unwritableShapes } = await buildFixture('alias-required-cycle');

    expect(unwritableShapes.map(({ kind }) => kind)).toContain(UnwritableShapeKind.aliasCycle);
  });
});

describe('test values taken from valid spec examples first (F35, M2c task 123, Gate M2-Q43)', () => {
  it('uses a path parameter’s example, a 3.1 examples[0], an object property’s example, and drops an example outside maxLength', async () => {
    const { unwritableShapes, files } = await buildFixture('test-value-examples');
    const test = files.find((file) => file.path === 'tests/api-resources/buckets.test.ts')?.content;

    expect(unwritableShapes).toEqual([]);
    expect(test).toContain("client.buckets.retrieve('my-data-bucket')");
    expect(test).toContain("region: 'eu-west-1'");
    expect(test).toContain("label: 'label'");
    expect(test).not.toContain('far-too-long-label');
    expect(test).toContain("settings: { owner: 'data-team' }");
  });

  it('does not use an example that matches two variants of a oneOf', async () => {
    const { files } = await buildFixture('test-value-examples');
    const test = files.find((file) => file.path === 'tests/api-resources/buckets.test.ts')?.content;

    expect(test).not.toContain("size: 'ab'");
  });

  it('never writes an example into the SDK’s types', async () => {
    const { files } = await buildFixture('test-value-examples');
    const resource = files.find((file) => file.path === 'src/resources/buckets.ts')?.content;

    expect(resource).not.toContain('my-data-bucket');
    expect(resource).not.toContain('data-team');
  });
});

describe('test values taken from examples through a $ref (M2c task 123, OD-57)', () => {
  it('uses the example of a $ref property’s component, and of a declared model’s property', async () => {
    const { files } = await buildFixture('test-value-examples');
    const test = files.find((file) => file.path === 'tests/api-resources/buckets.test.ts')?.content;

    expect(test).toContain("target: 'ref-bucket'");
    expect(test).toContain("bucket: { name: 'my-data-bucket' }");
  });
});
