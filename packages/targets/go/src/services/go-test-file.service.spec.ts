import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule, type ISdkModel } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { DiagnosticSeverity, type IOutputFile, UnwritableShapeKind } from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { EnvService, ToolchainService } from '../../../../core/src/index.js';
import { goColdBuildTimeoutMs } from '../../../../../test/support/go-build-limit.mjs';
import { listUnformattedGoFiles } from '../../../../../test/support/gofmt-check.mjs';
import { requireGoModuleCache } from '../../../../../tools/seed-go-modules.mjs';
import { buildFixtureModel } from '../../test/fixture-model.js';
import { runGoOffline } from '../../test/go-process.js';
import { createGoModule } from '../go.module.js';

const repositoryRoot = fileURLToPath(new URL('../../../../../', import.meta.url));
const toolchain = new ToolchainService(new EnvService());

/** A cards API: scalar body fields, a path argument, a required enum and an optional query enum. */
const cardsSpec = `openapi: 3.0.3
info: { title: Cards API, version: 1.0.0 }
paths:
  /cards:
    get:
      operationId: listCards
      parameters:
        - { name: limit, in: query, schema: { type: integer } }
        - { name: status, in: query, schema: { type: string, enum: [open, closed] } }
      responses:
        '200':
          description: The cards.
          content:
            application/json:
              schema: { type: array, items: { $ref: '#/components/schemas/Card' } }
    post:
      operationId: createCard
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [name]
              properties:
                name: { type: string }
                tier: { type: integer }
                active: { type: boolean }
                rate: { type: number }
      responses:
        '200':
          description: The card.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Card' }
  /cards/{card_id}:
    get:
      operationId: getCard
      parameters:
        - { name: card_id, in: path, required: true, schema: { type: string } }
      responses:
        '200':
          description: The card.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Card' }
  /cards/{card_id}/freeze:
    post:
      operationId: freezeCard
      parameters:
        - { name: card_id, in: path, required: true, schema: { type: string } }
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [reason]
              properties:
                reason: { type: string, enum: [lost, stolen] }
      responses:
        '200':
          description: The card.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Card' }
components:
  schemas:
    Card:
      type: object
      required: [id]
      properties:
        id: { type: string }
  securitySchemes:
    BearerAuth: { type: http, scheme: bearer }
security:
  - BearerAuth: []
`;

/** The README examples the client and usage tests call, as every pinned config sets both. */
const readmeExamples = `readme:
  example_requests:
    default:
      type: request
      endpoint: get /cards/{card_id}
      params: { card_id: card_1 }
    headline:
      type: request
      endpoint: post /cards
      params: { name: Pinned }
`;

/**
 * The cards config on one surface.
 *
 * @param options - the Go target's options, without braces.
 * @param extra - more top-level keys: the README examples, settings.
 * @returns the config.
 */
const cardsConfig = (options: string, extra: string): string => `organization: { name: acme }
environments:
  production: https://api.cards.invalid
client_settings:
  opts:
    api_key: { type: string, read_env: ACME_API_KEY, auth: { security_scheme: BearerAuth } }
resources:
  cards:
    models: { card: Card }
    methods:
      list: get /cards
      create: post /cards
      retrieve: get /cards/{card_id}
      freeze: post /cards/{card_id}/freeze
targets:
  go: { package_name: acme, options: { go_module_path_override: example.invalid/acme-go${options} } }
${extra}`;

/** The function a test's body is, from its `func` line to the closing brace at column 0. */
const findTest = (file: IOutputFile | undefined, name: string): string =>
  new RegExp(`func ${name}\\(t \\*testing\\.T\\) \\{\\n[\\s\\S]*?\\n\\}\\n`, 'u').exec(
    file?.content ?? '',
  )?.[0] ?? '';

describe('GoTestFileService (M5b task 466): the generated tests', () => {
  const { yamlSourceService } = createSourcePositionsModule();
  const { modelNamingService } = createSdkModelModule(
    createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null)),
    createConfigModule(yamlSourceService),
  );
  const { goWriter } = createGoModule(modelNamingService);
  let root: string;

  /** Builds the cards model with a config. */
  const buildModel = async (config: string, spec: string = cardsSpec): Promise<ISdkModel> => {
    const directory = mkdtempSync(join(root, 'cards-'));
    writeFileSync(join(directory, 'openapi.yml'), spec);
    writeFileSync(join(directory, 'stainless.yml'), config);
    return buildFixtureModel(directory, ['go']);
  };

  /** Writes the cards SDK and returns its files by path. */
  const writeFiles = async (config: string): Promise<Map<string, IOutputFile>> => {
    const files = await goWriter.write(await buildModel(config), {
      generatorVersion: '0.0.0-test',
      sdkJson: null,
      dependencyReleases: new Map(),
    });
    return new Map(files.map((file) => [file.path, file]));
  };

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-go-tests-'));
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('writes one bannered <resource>_test.go in package <pkg>_test, a test per method, as O and H do', async () => {
    const files = await writeFiles(cardsConfig('', readmeExamples));
    const cardTests = files.get('card_test.go');

    expect(cardTests?.content).toMatch(/^\/\/ File generated from our OpenAPI spec by stainlex/u);
    expect(cardTests?.content).toContain('\npackage acme_test\n');
    expect(cardTests?.content).toContain(
      [
        'import (',
        '\t"context"',
        '\t"errors"',
        '\t"os"',
        '\t"testing"',
        '',
        '\t"example.invalid/acme-go"',
        '\t"example.invalid/acme-go/internal/testutil"',
        '\t"example.invalid/acme-go/option"',
        ')',
      ].join('\n'),
    );
    expect(
      [...(cardTests?.content ?? '').matchAll(/^func (Test\w+)\(/gmu)].map(([, name]) => name),
    ).toEqual([
      'TestCardNewWithOptionalParams',
      'TestCardGet',
      'TestCardListWithOptionalParams',
      'TestCardFreeze',
    ]);
    expect(findTest(cardTests, 'TestCardGet')).toBe(
      [
        'func TestCardGet(t *testing.T) {',
        '\tbaseURL := "http://localhost:4010"',
        '\tif envURL, ok := os.LookupEnv("TEST_API_BASE_URL"); ok {',
        '\t\tbaseURL = envURL',
        '\t}',
        '\tif !testutil.CheckTestServer(t, baseURL) {',
        '\t\treturn',
        '\t}',
        '\tclient := acme.NewClient(',
        '\t\toption.WithBaseURL(baseURL),',
        '\t\toption.WithAPIKey("My API Key"),',
        '\t)',
        '\t_, err := client.Cards.Get(context.TODO(), "card_id")',
        '\tif err != nil {',
        '\t\tvar apierr *acme.Error',
        '\t\tif errors.As(err, &apierr) {',
        '\t\t\tt.Log(string(apierr.DumpRequest(true)))',
        '\t\t}',
        '\t\tt.Fatalf("err should be nil: %s", err.Error())',
        '\t}',
        '}',
        '',
      ].join('\n'),
    );
  });

  it('fills every scalar field on v1 through F, numbers as O writes them', async () => {
    const files = await writeFiles(cardsConfig('', readmeExamples));

    expect(findTest(files.get('card_test.go'), 'TestCardNewWithOptionalParams')).toContain(
      [
        '\t_, err := client.Cards.New(context.TODO(), acme.CardNewParams{',
        '\t\tName:   acme.F("name"),',
        '\t\tActive: acme.F(true),',
        '\t\tRate:   acme.F(0.000000),',
        '\t\tTier:   acme.F(int64(0)),',
        '\t})',
      ].join('\n'),
    );
  });

  it('fills a required field bare and an optional one through its helper on v2, as H does', async () => {
    const files = await writeFiles(cardsConfig(', enable_v2: true', readmeExamples));

    expect(findTest(files.get('card_test.go'), 'TestCardNewWithOptionalParams')).toContain(
      [
        '\t_, err := client.Cards.New(context.TODO(), acme.CardNewParams{',
        '\t\tName:   "name",',
        '\t\tActive: acme.Bool(true),',
        '\t\tRate:   acme.Float(0),',
        '\t\tTier:   acme.Int(0),',
        '\t})',
      ].join('\n'),
    );
  });

  it.each([
    [
      'v1',
      '',
      [
        '\t\tName:           acme.F("name"),',
        '\t\tActive:         acme.F(true),',
        '\t\tRate:           acme.F(0.000000),',
        '\t\tTier:           acme.F(int64(0)),',
        '\t\tIdempotencyKey: acme.F("Idempotency-Key"),',
      ],
    ],
    [
      'v2',
      ', enable_v2: true',
      [
        '\t\tName:           "name",',
        '\t\tActive:         acme.Bool(true),',
        '\t\tRate:           acme.Float(0),',
        '\t\tTier:           acme.Int(0),',
        '\t\tIdempotencyKey: acme.String("Idempotency-Key"),',
      ],
    ],
  ])(
    'writes a header field after the body fields in the %s test call, as the params struct declares them',
    async (_surface, options, fieldLines) => {
      const headerSpec = cardsSpec.replace(
        '      operationId: createCard\n',
        '      operationId: createCard\n      parameters:\n        - { name: Idempotency-Key, in: header, schema: { type: string } }\n',
      );
      const model = await buildModel(cardsConfig(options, readmeExamples), headerSpec);
      const files = await goWriter.write(model, {
        generatorVersion: '0.0.0-test',
        sdkJson: null,
        dependencyReleases: new Map(),
      });
      const cardTests = files.find(({ path }) => path === 'card_test.go');

      expect(headerSpec).not.toBe(cardsSpec);
      expect(findTest(cardTests, 'TestCardNewWithOptionalParams')).toContain(fieldLines.join('\n'));
    },
  );

  it('leaves out an optional value it cannot write, and skips a test whose required value it cannot write, warning of each', async () => {
    const model = await buildModel(cardsConfig('', readmeExamples));
    const files = new Map(
      (
        await goWriter.write(model, {
          generatorVersion: '0.0.0-test',
          sdkJson: null,
          dependencyReleases: new Map(),
        })
      ).map((file) => [file.path, file]),
    );
    const freeze = findTest(files.get('card_test.go'), 'TestCardFreeze');

    expect(findTest(files.get('card_test.go'), 'TestCardListWithOptionalParams')).toContain(
      '\t_, err := client.Cards.List(context.TODO(), acme.CardListParams{\n\t\tLimit: acme.F(int64(0)),\n\t})',
    );
    expect(freeze).toContain(
      '\tt.Skip("skipped: reason is an enum, which the Go test writer does not write yet")\n',
    );
    expect(freeze).toContain(
      '\t_, err := client.Cards.Freeze(\n\t\tcontext.TODO(),\n\t\t"card_id",\n\t\tacme.CardFreezeParams{},\n\t)',
    );
    expect(
      goWriter
        .inspect(model)
        .warnings.filter(({ code }) => code === 'Test/ValueOmitted')
        .map(({ description }) => description),
    ).toEqual([
      'method cards.list: status is left out of the test with optional params: an enum, which the Go test writer does not write yet',
      'method cards.freeze: the test is generated as skipped: reason is an enum, which the Go test writer does not write yet',
    ]);
  });

  it('writes the mock tests as skipped under disable_mock_tests, as H does', async () => {
    const files = await writeFiles(
      cardsConfig('', `${readmeExamples}settings:\n  disable_mock_tests: true\n`),
    );

    expect(findTest(files.get('card_test.go'), 'TestCardGet')).toMatch(
      /^func TestCardGet\(t \*testing\.T\) \{\n\tt\.Skip\("Mock server tests are disabled"\)\n\tbaseURL/u,
    );
    expect(findTest(files.get('usage_test.go'), 'TestUsage')).toContain(
      '\tt.Skip("Mock server tests are disabled")\n',
    );
    expect(files.get('client_test.go')?.content).not.toContain('t.Skip(');
  });

  it('writes usage_test.go from the headline example, as K, O and H do', async () => {
    const v1 = await writeFiles(cardsConfig('', readmeExamples));
    const v2 = await writeFiles(cardsConfig(', enable_v2: true', readmeExamples));

    expect(findTest(v1.get('usage_test.go'), 'TestUsage')).toContain(
      [
        '\tresponse, err := client.Cards.New(context.TODO(), acme.CardNewParams{',
        '\t\tName: acme.F("Pinned"),',
        '\t})',
        '\tif err != nil {',
        '\t\tt.Error(err)',
        '\t\treturn',
        '\t}',
        '\tt.Logf("%+v\\n", response)',
        '}',
      ].join('\n'),
    );
    expect(findTest(v2.get('usage_test.go'), 'TestUsage')).toContain(
      [
        '\tresponse, err := client.Cards.New(context.TODO(), acme.CardNewParams{',
        '\t\tName: "Pinned",',
        '\t})',
        '\tif err != nil {',
        '\t\tt.Fatalf("err should be nil: %s", err.Error())',
        '\t}',
        '\tt.Logf("%+v\\n", response)',
        '}',
      ].join('\n'),
    );
  });

  it('writes a fresh client_test.go calling the default example, with the client name and the default retries', async () => {
    const model = await buildModel(cardsConfig('', readmeExamples));
    const clientTests = (
      await goWriter.write(model, {
        generatorVersion: '0.0.0-test',
        sdkJson: null,
        dependencyReleases: new Map(),
      })
    ).find(({ path }) => path === 'client_test.go');

    expect(
      [...(clientTests?.content ?? '').matchAll(/^func (Test\w+)\(/gmu)].map(([, name]) => name),
    ).toEqual([
      'TestUserAgentHeader',
      'TestRetryAfter',
      'TestDeleteRetryCountHeader',
      'TestOverwriteRetryCountHeader',
      'TestRetryAfterMs',
      'TestContextCancel',
      'TestContextCancelDelay',
      'TestContextDeadline',
    ]);
    expect(clientTests?.content).toContain(
      `\tif userAgent != fmt.Sprintf("${model.client.className}/Go %s", internal.PackageVersion) {`,
    );
    expect(clientTests?.content).toContain(
      '\t_, _ = client.Cards.Get(context.Background(), "card_1")\n',
    );
    expect(clientTests?.content).toContain('\tif attempts != 3 {\n');
    expect(clientTests?.content).toContain(
      '\texpectedRetryCountHeaders := []string{"0", "1", "2"}\n',
    );
  });

  it('writes no client_test.go or usage_test.go without the default or headline example, with a Note for each', async () => {
    const model = await buildModel(cardsConfig('', ''));
    const paths = (
      await goWriter.write(model, {
        generatorVersion: '0.0.0-test',
        sdkJson: null,
        dependencyReleases: new Map(),
      })
    ).map(({ path }) => path);

    expect(paths).toContain('card_test.go');
    expect(paths).not.toContain('client_test.go');
    expect(paths).not.toContain('usage_test.go');
    expect(
      goWriter
        .inspect(model)
        .warnings.filter(({ code }) => code === 'Test/NotWritten')
        .map(({ severity, description, configKeyPath }) => ({
          severity,
          description,
          configKeyPath,
        })),
    ).toEqual([
      {
        severity: DiagnosticSeverity.note,
        description:
          'client_test.go is not written: its tests call the readme.example_requests.default example, which the config does not set',
        configKeyPath: 'readme.example_requests',
      },
      {
        severity: DiagnosticSeverity.note,
        description:
          'usage_test.go is not written: its test calls the readme.example_requests.headline example, which the config does not set',
        configKeyPath: 'readme.example_requests',
      },
    ]);
  });

  it('writes a number the default example gives a path param as its text, never an empty argument (review finding 1)', async () => {
    const model = await buildModel(
      cardsConfig('', readmeExamples.replace('card_id: card_1', 'card_id: 123')),
    );
    const clientTests = (
      await goWriter.write(model, {
        generatorVersion: '0.0.0-test',
        sdkJson: null,
        dependencyReleases: new Map(),
      })
    ).find(({ path }) => path === 'client_test.go');

    expect(clientTests?.content).toContain(
      '\t_, _ = client.Cards.Get(context.Background(), "123")\n',
    );
    expect(clientTests?.content).not.toContain('context.Background(), "")');
    expect(
      goWriter.inspect(model).warnings.filter(({ code }) => code === 'Test/NotWritten'),
    ).toEqual([]);
  });

  it('leaves client_test.go out, with a Note at the param, when the default example gives a path param no text', async () => {
    const model = await buildModel(
      cardsConfig('', readmeExamples.replace('card_id: card_1', 'card_id: [card_1]')),
    );
    const paths = (
      await goWriter.write(model, {
        generatorVersion: '0.0.0-test',
        sdkJson: null,
        dependencyReleases: new Map(),
      })
    ).map(({ path }) => path);

    expect(paths).not.toContain('client_test.go');
    expect(paths).toContain('usage_test.go');
    expect(
      goWriter
        .inspect(model)
        .warnings.filter(({ code }) => code === 'Test/NotWritten')
        .map(({ description, configKeyPath }) => ({ description, configKeyPath })),
    ).toEqual([
      {
        description:
          'client_test.go is not written: its tests call the readme.example_requests.default example, whose card_id is a value the test has no path text for',
        configKeyPath: 'readme.example_requests.default.params.card_id',
      },
    ]);
  });

  it('raises Test/NotWritten for the streaming client tests it leaves out, at the streaming method', async () => {
    const fixture = join(repositoryRoot, 'packages/conformance/fixtures/streaming');
    const config = readFileSync(join(fixture, 'stainless.yml'), 'utf8').replace(
      /typescript: \{[^}]*\}/u,
      'go: { package_name: acme, options: { go_module_path_override: example.invalid/acme-go, enable_v2: true } }',
    );
    const model = await buildModel(
      `${config}readme:
  example_requests:
    default:
      type: request
      endpoint: post /messages
      params: { model: m_1 }
`,
      readFileSync(join(fixture, 'openapi.yml'), 'utf8'),
    );
    const notes = goWriter
      .inspect(model)
      .warnings.filter(({ code }) => code === 'Test/NotWritten')
      .map(({ description, specPointer }) => ({ description, specPointer }));

    expect(notes).toContainEqual({
      description:
        'client_test.go leaves out TestContextDeadlineStreaming and TestContextDeadlineStreamingWithRequestTimeout: which streaming method they call is a rule no pinned Go SDK states',
      specPointer: '/paths/~1messages/post',
    });
  });

  it('refuses a test value no value satisfies as a shape, rather than failing the build', async () => {
    const contradictorySpec = cardsSpec.replace(
      'name: { type: string }',
      'name: { type: string, minLength: 5, maxLength: 2 }',
    );
    const model = await buildModel(cardsConfig('', readmeExamples), contradictorySpec);

    expect(contradictorySpec).not.toBe(cardsSpec);
    expect(
      goWriter.inspect(model).shapes.map(({ kind, description }) => ({ kind, description })),
    ).toEqual([
      {
        kind: UnwritableShapeKind.testValue,
        description: expect.stringMatching(
          /^method cards\.create: name is .+, so no test value satisfies the spec$/u,
        ) as string,
      },
    ]);
  });

  it.each(['', ', enable_v2: true'])(
    'writes tests that are gofmt-canonical and vet clean (options: "%s")',
    { timeout: goColdBuildTimeoutMs },
    async (options) => {
      requireGoModuleCache(repositoryRoot);
      const directory = mkdtempSync(join(root, 'sdk-'));
      for (const file of (await writeFiles(cardsConfig(options, readmeExamples))).values()) {
        mkdirSync(dirname(join(directory, file.path)), { recursive: true });
        writeFileSync(join(directory, file.path), file.content);
      }

      expect(listUnformattedGoFiles(toolchain, directory)).toEqual([]);
      await expect(runGoOffline(directory, ['vet', './...'])).resolves.toBeTypeOf('string');
    },
  );
});
