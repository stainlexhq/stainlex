import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  type IPrimitiveTypeReference,
  type ISdkModel,
  noValueConstraints,
  PrimitiveKind,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import type { IOutputFile } from '@stainlex/writer-kit';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildConformanceFixtureModel, buildFixtureModel } from '../../test/fixture-model.js';
import {
  createTestPythonModule,
  graftUploads,
  skeletonFixtureDirectory,
  withPythonPackage,
} from './python-fixture.spec-support.js';

/** The generated-test fixture: two path params, a bounded query, a JSON body and a delete. */
const generatedTestsFixture = fileURLToPath(
  new URL('../../../../../test/fixtures/target-python/generated-tests/', import.meta.url),
);

/** The recursion-cut fixture: `items.create` sends a recursive schema no model names (D1-a). */
const recursionCutFixture = fileURLToPath(
  new URL('../../../../../test/fixtures/target-python/recursion-cut/', import.meta.url),
);

const conformanceFixtures = fileURLToPath(
  new URL('../../../../conformance/fixtures/', import.meta.url),
);

/** Writes the SDK of a model. */
function writeSdk(model: ISdkModel): Promise<readonly IOutputFile[]> {
  return createTestPythonModule().pythonWriter.write(model, {
    generatorVersion: '0.0.0-spec',
    sdkJson: null,
    dependencyReleases: new Map(),
  });
}

/** One file's content. */
function contentOf(files: readonly IOutputFile[], path: string): string {
  const file = files.find((candidate) => candidate.path === path);
  if (file === undefined) {
    throw new Error(`no ${path} in the output`);
  }
  return file.content;
}

describe('the generated resource tests, by method shape (M5a task 421 fix round 1)', () => {
  let model: ISdkModel;
  let files: readonly IOutputFile[];

  beforeAll(async () => {
    model = await buildFixtureModel(generatedTestsFixture, ['python']);
    files = await writeSdk(model);
  });

  it('is the generated-tests snapshot of test_cards.py and test_accounts.py', () => {
    expect(contentOf(files, 'tests/api_resources/test_cards.py')).toMatchSnapshot();
    expect(contentOf(files, 'tests/api_resources/test_accounts.py')).toMatchSnapshot();
  });

  it('empties each path param in turn, in path order, written as keywords beside another parameter', () => {
    const accounts = contentOf(files, 'tests/api_resources/test_accounts.py');

    expect(accounts).toContain('account_id="account_id",\n            card_id="card_id",');
    const accountFirst = accounts.indexOf("for `account_id` but received ''");
    const cardSecond = accounts.indexOf("for `card_id` but received ''");
    expect(accountFirst).toBeGreaterThan(0);
    expect(cardSecond).toBeGreaterThan(accountFirst);
  });

  it('writes the bounded, padded and listed values, and an all-params test only where it differs', () => {
    const cards = contentOf(files, 'tests/api_resources/test_cards.py');

    expect(cards).toContain('name="namexxxxxxxx",');
    expect(cards).toContain('tags=["tags", "tags"],');
    expect(cards).toContain('metadata={"region": "eu"},');
    expect(cards).toContain('status="active",');
    expect(cards).toContain('limit=5,');
    expect(cards).toContain('limit=1,');
    expect(cards).toContain('kind="physical",');
    expect(cards).toContain('def test_method_search_with_all_params(');
    expect(cards).not.toContain('def test_method_remove_with_all_params(');
  });

  it('leaves out only what the deriver omits: an optional holder (D4, T15), or a T16 or T17 method', () => {
    const omissions = createTestPythonModule()
      .pythonWriter.inspect(model)
      .warnings.filter(({ code }) => code === 'Test/ValueOmitted');
    const rules = contentOf(files, 'tests/api_resources/test_rules.py');

    expect(omissions.map(({ description }) => description)).toEqual([
      'parameter weight of method rules.weigh: weight is left out of the Python test with all params, because weight is a oneOf value that may match UnionVariant0, UnionVariant1',
      'parameter filters of method rules.filter: filters is left out of the Python test with all params, because filters is a list of objects, which a query string cannot encode',
      'method rules.fail: its Python tests are left out, because the operation is declared with no success response, so no mock answers it',
      'method rules.public: its Python tests are left out, because the operation is one with no authentication (its only security alternative is {}), while the test client sends credentials',
      'method rules.hidden: its Python tests are left out, because params is an object whose required secret no property declares',
    ]);
    expect(rules).toContain('def test_method_weigh_with_all_params(');
    expect(rules).not.toContain('weight=');
    expect(rules).not.toContain('filters=');
    expect(rules).not.toMatch(/def test_\w+_(fail|public)\(/);
  });

  it('writes the values the deriver lifted from the fail-safe (task 474)', () => {
    const rules = contentOf(files, 'tests/api_resources/test_rules.py');

    expect(rules).toContain('code="AAA-00",');
    expect(rules).toContain('payload="AAAA",');
    expect(rules).not.toContain('"abc"');
    expect(rules).toContain('pet={"name": "name"},');
    expect(rules).toContain('choice="choice",');
    expect(rules).toContain('contact={"email": "pat@example.com", "name": "Pat"},');
    expect(rules).toContain('at="2024-01-01T00:00:00Z",');
    expect(rules).toContain('prefs={"theme": "theme"},');
    expect(rules).toMatch(/def test_method_tune\(self[^\n]*\n[^\n]*\n\s+color="color",/);
  });

  it('blocks the plain call when a field minProperties needs has no valid value (fix round 1, L3)', async () => {
    const ambiguous: TypeReference = {
      kind: TypeReferenceKind.union,
      variants: [PrimitiveKind.number, PrimitiveKind.integer].map((primitive, index) => ({
        name: `variant_${index}`,
        type: {
          kind: TypeReferenceKind.primitive,
          primitive,
          format: null,
          constraints: null,
          isNullable: false,
          isRecursionCut: false,
        },
        discriminatorValue: null,
        reference: null,
        deprecation: null,
        excludedTargets: [],
        namingOverrides: [],
      })),
      discriminatorProperty: null,
      isExclusive: true,
      isNullable: false,
      namingOverrides: [],
    };
    const unsatisfied = {
      ...model,
      resources: model.resources.map((resource) => ({
        ...resource,
        methods: resource.methods.map((method) =>
          method.name !== 'tune'
            ? method
            : {
                ...method,
                parameters: method.parameters.map((parameter) =>
                  parameter.name === 'color' ? { ...parameter, type: ambiguous } : parameter,
                ),
              },
        ),
      })),
    };
    const omissions = createTestPythonModule()
      .pythonWriter.inspect(unsatisfied)
      .warnings.filter(({ description }) => description.includes('rules.tune'));
    const rules = contentOf(await writeSdk(unsatisfied), 'tests/api_resources/test_rules.py');

    expect(omissions.map(({ description }) => description)).toEqual([
      'parameter color of method rules.tune: its Python tests are left out, because color is a oneOf value that may match variant_0, variant_1',
    ]);
    expect(rules).not.toContain('def test_method_tune');
  });

  it('leaves a method untested when a required parameter is excluded from Python (fix round 2, N2)', async () => {
    const excluded = {
      ...model,
      resources: model.resources.map((resource) => ({
        ...resource,
        methods: resource.methods.map((method) =>
          method.name !== 'encoded'
            ? method
            : {
                ...method,
                parameters: method.parameters.map((parameter) =>
                  parameter.name === 'payload'
                    ? { ...parameter, excludedTargets: ['python'] }
                    : parameter,
                ),
              },
        ),
      })),
    };
    const omissions = createTestPythonModule()
      .pythonWriter.inspect(excluded)
      .warnings.filter(({ description }) => description.includes('rules.encoded'));
    const rules = contentOf(await writeSdk(excluded), 'tests/api_resources/test_rules.py');

    expect(omissions.map(({ description }) => description)).toEqual([
      'parameter payload of method rules.encoded: its Python tests are left out, because payload is a required parameter excluded from Python, which the SDK method does not take',
    ]);
    expect(rules).not.toContain('def test_method_encoded');
  });

  it('honours every object keyword the deriver lifted: maxProperties, forbidden sets, alternatives', () => {
    const rules = contentOf(files, 'tests/api_resources/test_rules.py').split(
      'class TestAsyncRules',
    )[0];
    const callOf = (test: string): string =>
      new RegExp(`def ${test}\\(self[^\\n]*\\n([^\\n]*\\n(?: {12}[^\\n]*\\n)*)`).exec(
        rules ?? '',
      )?.[1] ?? '';

    expect(callOf('test_method_cap_with_all_params')).toContain('first="first",');
    expect(callOf('test_method_cap_with_all_params')).not.toContain('second=');
    expect(callOf('test_method_trim')).toContain('opts={},');
    expect(callOf('test_method_trim_with_all_params')).toContain('opts={"first": "first"},');
    expect(callOf('test_method_exclude_with_all_params')).not.toContain('second=');
    expect(callOf('test_method_pick')).toContain('first="first",');
    expect(rules).not.toContain('def test_method_hidden');
  });

  it('skips every test of a method with a Python skip_test_reason, and all under disable_mock_tests', async () => {
    const skipped = {
      ...model,
      resources: model.resources.map((resource) => ({
        ...resource,
        methods: resource.methods.map((method) =>
          method.name === 'search' ? { ...method, pythonSkipTestReason: 'needs fixtures' } : method,
        ),
      })),
    };
    const cards = contentOf(await writeSdk(skipped), 'tests/api_resources/test_cards.py');

    expect(cards).toContain(
      '    @pytest.mark.skip(reason="needs fixtures")\n    @parametrize\n    def test_method_search(',
    );
    expect(cards.match(/reason="needs fixtures"/g)).toHaveLength(8);

    const disabled = {
      ...model,
      testSettings: { ...model.testSettings, isMockTestDisabled: true },
    };
    const allSkipped = contentOf(await writeSdk(disabled), 'tests/api_resources/test_cards.py');
    expect(allSkipped.match(/@parametrize/g)?.length).toBe(
      allSkipped.match(/@pytest\.mark\.skip\(reason="mock server tests are disabled"\)/g)?.length,
    );
  });

  it('derives a patterned value, which 421 left untested (ON-67, task 474)', async () => {
    const patternedString: IPrimitiveTypeReference = {
      kind: TypeReferenceKind.primitive,
      primitive: PrimitiveKind.string,
      format: null,
      constraints: { ...noValueConstraints, pattern: '^[a-z]+$' },
      isNullable: false,
      isRecursionCut: false,
    };
    const patterned = {
      ...model,
      resources: model.resources.map((resource) => ({
        ...resource,
        methods: resource.methods.map((method) =>
          method.name !== 'search'
            ? method
            : {
                ...method,
                parameters: method.parameters.map((parameter) =>
                  parameter.name === 'status'
                    ? {
                        ...parameter,
                        type: patternedString,
                      }
                    : parameter,
                ),
              },
        ),
      })),
    };
    const omissions = createTestPythonModule()
      .pythonWriter.inspect(patterned)
      .warnings.filter(({ code }) => code === 'Test/ValueOmitted');
    const cards = contentOf(await writeSdk(patterned), 'tests/api_resources/test_cards.py');
    const status = /status="([^"]*)",/.exec(cards)?.[1];

    expect(omissions.filter(({ description }) => description.includes('cards.search'))).toEqual([]);
    expect(cards).toContain('def test_method_search');
    expect(status).toMatch(/^[a-z]+$/);
  });

  it('checks a paginated result against its page class', async () => {
    const paginated = withPythonPackage(
      await buildConformanceFixtureModel('pagination-single'),
      'acme',
    );
    const pageFiles = await writeSdk(paginated);
    const testFile = pageFiles.find(({ path }) => path.startsWith('tests/api_resources/test_'));

    expect(testFile?.content).toMatch(
      /assert_matches_type\(Sync\w+\[\w+\], \w+, path=\["response"\]\)/,
    );
    expect(testFile?.content).toMatch(
      /assert_matches_type\(Async\w+\[\w+\], \w+, path=\["response"\]\)/,
    );
  });

  it('leaves a method untested when a value sdk-model cut by recursion blocks it (D1-a, D4)', async () => {
    const recursive = await buildFixtureModel(recursionCutFixture, ['python']);
    const omissions = createTestPythonModule()
      .pythonWriter.inspect(recursive)
      .warnings.filter(({ code }) => code === 'Test/ValueOmitted');
    const items = contentOf(await writeSdk(recursive), 'tests/api_resources/test_items.py');

    expect(omissions.map(({ description }) => description)).toEqual([
      'parameter chain of method items.create: its Python tests are left out, because next is a recursive schema cut where it recurs',
    ]);
    expect(items).not.toContain('def test_method_create');
    expect(items).toContain('def test_method_retrieve');
  });

  it('checks a no-content result against None (UNCONFIRMED)', () => {
    const cards = contentOf(files, 'tests/api_resources/test_cards.py');

    expect(cards).toContain('assert_matches_type(None, card, path=["response"])');
  });

  it('reports each method left untested as Test/ValueOmitted, naming why', async () => {
    const skeleton = await buildFixtureModel(skeletonFixtureDirectory, ['python']);
    const uploads = await buildFixtureModel(join(conformanceFixtures, 'uploads'), ['python']);
    const omissions = createTestPythonModule()
      .pythonWriter.inspect(graftUploads(skeleton, uploads))
      .warnings.filter(({ code }) => code === 'Test/ValueOmitted');

    expect(omissions.length).toBeGreaterThan(0);
    expect(omissions.map(({ description }) => description).join('\n')).toMatch(
      /its Python tests are left out, because the operation is a (binary or text response|raw body argument)/,
    );
  });
});
