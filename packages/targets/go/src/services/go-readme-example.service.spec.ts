import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule, type ISdkModel } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { DiagnosticSeverity, type IOutputFile, ReadmeSectionKind } from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildFixtureModel } from '../../test/fixture-model.js';
import { createGoModule } from '../go.module.js';

/** A cards API with a paged list, a path argument, and a deprecated method, query field and property. */
const cardsSpec = `openapi: 3.0.3
info: { title: Cards API, version: 1.0.0 }
paths:
  /cards:
    get:
      operationId: listCards
      parameters:
        - { name: limit, in: query, schema: { type: integer } }
        - { name: starting_after, in: query, schema: { type: string } }
      responses:
        '200':
          description: The cards.
          content:
            application/json:
              schema:
                type: object
                required: [data, has_more]
                properties:
                  data: { type: array, items: { $ref: '#/components/schemas/Card' } }
                  has_more: { type: boolean }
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
                tier:
                  type: integer
                  deprecated: true
                  x-stainless-deprecation-message: Use name instead.
      responses:
        '200':
          description: The card.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Card' }
  /cards/{card_id}:
    get:
      operationId: getCard
      deprecated: true
      parameters:
        - { name: card_id, in: path, required: true, schema: { type: string } }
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
        legacy_id: { type: string, deprecated: true }
  securitySchemes:
    BearerAuth: { type: http, scheme: bearer }
security:
  - BearerAuth: []
`;

/** The README examples every block reads: a headline, an errors and a pagination slot, the rest from `default`. */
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
      assign_to: card
      response_property: id
    errors:
      type: request
      endpoint: post /cards
      params: { name: Broken }
    pagination:
      type: request
      endpoint: get /cards
      params: { limit: 10 }
      assign_to: card
`;

/**
 * The cards config on one surface.
 *
 * @param options - the Go target's options, without braces.
 * @param extra - more top-level keys: the README examples.
 * @returns the config.
 */
const cardsConfig = (options: string, extra: string): string => `organization: { name: acme }
environments:
  production: https://api.cards.invalid
client_settings:
  opts:
    api_key: { type: string, read_env: ACME_API_KEY, auth: { security_scheme: BearerAuth } }
pagination:
  - name: cursor_id_page
    type: cursor_id
    request:
      starting_after:
        { type: string, x-stainless-pagination-property: { purpose: next_cursor_id_param } }
    response:
      data:
        type: array
        x-stainless-pagination-property: { purpose: items }
        items:
          type: object
          properties:
            id: { type: string, x-stainless-pagination-property: { purpose: cursor_item_id } }
      has_more: { type: boolean, x-stainless-pagination-property: { purpose: has_next_page, required: true } }
resources:
  cards:
    models: { card: Card }
    methods:
      list: { endpoint: get /cards, paginated: cursor_id_page }
      create: post /cards
      retrieve: get /cards/{card_id}
targets:
  go: { package_name: acme, options: { go_module_path_override: example.invalid/acme-go${options} } }
${extra}`;

/** Lists the lines of a fenced `go` block in a README section, without the fences. */
const listBlocks = (section: string | null): string[] =>
  [...(section ?? '').matchAll(/```go\n([\s\S]*?)\n```/gu)].map(([, code]) => code ?? '');

describe('GoReadmeExampleService (M18 task 1339): the README code blocks and the deprecation comments', () => {
  const { yamlSourceService } = createSourcePositionsModule();
  const { modelNamingService } = createSdkModelModule(
    createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null)),
    createConfigModule(yamlSourceService),
  );
  const { goWriter } = createGoModule(modelNamingService);
  const profile = goWriter.languageProfile;
  let root: string;

  /** Builds the cards model with a config, and the cards spec unless another is given. */
  const buildModel = async (config: string, spec = cardsSpec): Promise<ISdkModel> => {
    const directory = mkdtempSync(join(root, 'cards-'));
    writeFileSync(join(directory, 'openapi.yml'), spec);
    writeFileSync(join(directory, 'stainless.yml'), config);
    return buildFixtureModel(directory, ['go']);
  };

  /** Renders one README section of the cards SDK. */
  const renderSection = async (config: string, kind: ReadmeSectionKind): Promise<string | null> =>
    profile.renderReadmeSection?.(kind, await buildModel(config)) ?? null;

  /** Writes the cards SDK's files by path. */
  const writeFiles = async (config: string): Promise<Map<string, IOutputFile>> => {
    const files = await goWriter.write(await buildModel(config), {
      generatorVersion: '0.0.0-test',
      sdkJson: null,
      dependencyReleases: new Map(),
    });
    return new Map(files.map((file) => [file.path, file]));
  };

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-go-readme-'));
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('writes the Usage program from the headline example, with the credential option and its environment variable', async () => {
    const usage = await renderSection(cardsConfig('', readmeExamples), ReadmeSectionKind.usage);

    expect(listBlocks(usage)).toEqual([
      [
        'package main',
        '',
        'import (',
        '\t"context"',
        '\t"fmt"',
        '',
        '\t"example.invalid/acme-go"',
        '\t"example.invalid/acme-go/option"',
        ')',
        '',
        'func main() {',
        '\tclient := acme.NewClient(',
        '\t\toption.WithAPIKey("My API Key"), // defaults to os.LookupEnv("ACME_API_KEY")',
        '\t)',
        '\tcard, err := client.Cards.New(context.TODO(), acme.CardNewParams{',
        '\t\tName: acme.F("Pinned"),',
        '\t})',
        '\tif err != nil {',
        '\t\tpanic(err.Error())',
        '\t}',
        '\tfmt.Printf("%+v\\n", card.ID)',
        '}',
        '',
      ].join('\n'),
    ]);
    expect(usage).toMatch(
      /^## Usage\n\nThe full API of this library can be found in \[api\.md\]\(api\.md\)\.\n\n```go\n/u,
    );
  });

  it('writes a v2 call as the surface takes it, a bare required value', async () => {
    const usage = await renderSection(
      cardsConfig(', enable_v2: true', readmeExamples),
      ReadmeSectionKind.usage,
    );

    expect(listBlocks(usage)[0]).toContain(
      '\tcard, err := client.Cards.New(context.TODO(), acme.CardNewParams{\n\t\tName: "Pinned",\n\t})\n',
    );
  });

  it('writes Usage around a method that only streams as a loop over its events (R-J)', async () => {
    const config = cardsConfig(', enable_v2: true', readmeExamples)
      .replace('    methods:\n', '    methods:\n      watch: get /cards/events\n')
      .replace(
        / {4}headline:[^]*? {4}errors:/u,
        '    headline: { type: request, endpoint: get /cards/events, params: { since: card_1 } }\n    errors:',
      );
    const spec = cardsSpec.replace(
      '  /cards/{card_id}:\n',
      `  /cards/events:
    get:
      parameters: [{ name: since, in: query, schema: { type: string } }]
      responses:
        '200': { description: ok, content: { text/event-stream: { schema: { type: string } } } }
  /cards/{card_id}:
`,
    );
    const usage = profile.renderReadmeSection?.(
      ReadmeSectionKind.usage,
      await buildModel(config, spec),
    );

    expect(listBlocks(usage ?? null)[0]).toContain(
      [
        '\tstream := client.Cards.WatchStreaming(context.TODO(), acme.CardWatchParams{',
        '\t\tSince: acme.String("card_1"),',
        '\t})',
        '\tfor stream.Next() {',
        '\t\tevent := stream.Current()',
        '\t\tfmt.Printf("%+v\\n", event)',
        '\t}',
        '\tif err := stream.Err(); err != nil {',
        '\t\tpanic(err.Error())',
        '\t}',
        '}',
      ].join('\n'),
    );
  });

  it('names the client timeout under Timeouts only when requests have a default one (F20 acceptance 4)', async () => {
    const withDefault = await renderSection(
      cardsConfig(', default_request_timeout: true', readmeExamples),
      ReadmeSectionKind.timeouts,
    );
    const without = await renderSection(
      cardsConfig('', readmeExamples),
      ReadmeSectionKind.timeouts,
    );

    expect(without).toContain('Requests do not time out by default;');
    expect(withDefault).not.toContain('do not time out by default');
    expect(withDefault).toContain('Each attempt of a request times out after 60 s by default.');
    expect(listBlocks(withDefault)).toEqual(listBlocks(without));
  });

  it('writes the request-option, errors, timeouts, retries and raw-response blocks around the slot calls', async () => {
    const config = cardsConfig('', readmeExamples);
    const requestOptions = await renderSection(config, ReadmeSectionKind.requestOptions);
    const errors = await renderSection(config, ReadmeSectionKind.errors);
    const timeouts = await renderSection(config, ReadmeSectionKind.timeouts);
    const retries = await renderSection(config, ReadmeSectionKind.retries);
    const raw = await renderSection(config, ReadmeSectionKind.rawResponses);

    expect(requestOptions).toContain(
      'requests. For example:\n\n```go\nclient := acme.NewClient(\n',
    );
    expect(listBlocks(requestOptions)[0]).toContain(
      '\nclient.Cards.Get(context.TODO(), ...,\n\t// Override the header\n',
    );
    expect(errors).toContain('use the `errors.As` pattern:\n\n```go\n_, err := client.Cards.New(');
    expect(listBlocks(errors)[0]).toContain(
      '\tpanic(err.Error()) // POST "/cards": 400 Bad Request { ... }\n}',
    );
    expect(listBlocks(timeouts)[0]).toBe(
      [
        '// This sets the timeout for the request, including all the retries.',
        'ctx, cancel := context.WithTimeout(context.Background(), 5*time.Minute)',
        'defer cancel()',
        'client.Cards.Get(',
        '\tctx,',
        '\t"card_1",',
        '\t// This sets the per-retry timeout',
        '\toption.WithRequestTimeout(20*time.Second),',
        ')',
      ].join('\n'),
    );
    expect(listBlocks(retries)[0]).toBe(
      [
        '// Configure the default for all requests:',
        'client := acme.NewClient(',
        '\toption.WithMaxRetries(0), // default is 2',
        ')',
        '',
        '// Override per-request:',
        'client.Cards.Get(',
        '\tcontext.TODO(),',
        '\t"card_1",',
        '\toption.WithMaxRetries(5),',
        ')',
      ].join('\n'),
    );
    expect(listBlocks(raw)[0]).toContain(
      'var response *http.Response\nresult, err := client.Cards.Get(\n\tcontext.TODO(),\n\t"card_1",\n\toption.WithResponseInto(&response),\n)\nif err != nil {\n\t// handle error\n}\nfmt.Printf("%+v\\n", result)\n',
    );
  });

  it('writes both Pagination loops from the pagination example on v1, the items by the page scheme', async () => {
    const pagination = await renderSection(
      cardsConfig('', readmeExamples),
      ReadmeSectionKind.pagination,
    );

    expect(listBlocks(pagination)).toEqual([
      [
        'iter := client.Cards.ListAutoPaging(context.TODO(), acme.CardListParams{',
        '\tLimit: acme.F(int64(10)),',
        '})',
        '// Automatically fetches more pages as needed.',
        'for iter.Next() {',
        '\tcard := iter.Current()',
        '\tfmt.Printf("%+v\\n", card)',
        '}',
        'if err := iter.Err(); err != nil {',
        '\tpanic(err.Error())',
        '}',
      ].join('\n'),
      [
        'page, err := client.Cards.List(context.TODO(), acme.CardListParams{',
        '\tLimit: acme.F(int64(10)),',
        '})',
        'for page != nil {',
        '\tfor _, card := range page.Data {',
        '\t\tfmt.Printf("%+v\\n", card)',
        '\t}',
        '\tpage, err = page.GetNextPage()',
        '}',
        'if err != nil {',
        '\tpanic(err.Error())',
        '}',
      ].join('\n'),
    ]);
    expect(pagination).toContain('across all pages:\n\n```go\n');
    expect(pagination).toContain('`.GetNextPage()`, e.g.:\n\n```go\n');
  });

  it('keeps the section text with no block, and raises one Note naming the sections, when no example is set', async () => {
    const config = cardsConfig('', '');
    const model = await buildModel(config);
    const errors = profile.renderReadmeSection?.(ReadmeSectionKind.errors, model);

    expect(errors).not.toContain('```go');
    expect(errors).toContain('use the `errors.As` pattern.\n\nWhen other errors occur');
    expect(
      goWriter
        .inspect(model)
        .warnings.filter(({ code }) => code === 'Unsupported/ReadmeBlockOmitted'),
    ).toEqual([
      {
        code: 'Unsupported/ReadmeBlockOmitted',
        severity: DiagnosticSeverity.note,
        specPointer: null,
        configKeyPath: 'readme.example_requests',
        description:
          'README sections Usage, RequestOptions, Pagination, Errors, Timeouts, Retries, Accessing raw response data: the code example is left out, because the readme.example_requests slot it reads is not set, names a method the README cannot call, or gives a value the writer cannot write',
      },
    ]);
  });

  it('says in one Note that the README has no section for a nested_params example (F46, T4)', async () => {
    const nestedExample = `    nested_params:
      type: request
      endpoint: post /cards
      params: { name: Nested }
      response_property: id
`;
    const listNotes = async (examples: string): Promise<Array<Array<string | null | undefined>>> =>
      goWriter
        .inspect(await buildModel(cardsConfig('', examples)))
        .warnings.filter(({ code }) => code === 'Unsupported/ReadmeBlockOmitted')
        .map(({ configKeyPath, description }) => [configKeyPath, description]);

    expect(await listNotes(readmeExamples)).toEqual([]);
    expect(await listNotes(readmeExamples + nestedExample)).toEqual([
      [
        'readme.example_requests.nested_params',
        'The nested_params example, its response_property included, is left out, because the Go README has no section for nested params',
      ],
    ]);
  });

  it('ends the README with the Contributing section, linking the guide the target writes', async () => {
    const contributing = await renderSection(cardsConfig('', ''), ReadmeSectionKind.contributing);

    expect(contributing).toBe(
      '## Contributing\n\nSee [the contributing documentation](./CONTRIBUTING.md).',
    );
  });

  it('warns in the Middleware section of an API with client credentials only (M5)', async () => {
    const warning =
      'The middleware also sees the request for an OAuth2 token, which may go to another host: compare\n`req.URL.Host` before adding a credential.';
    const fixtures = new URL('../../../../conformance/fixtures/', import.meta.url);
    const buildModelOf = async (name: string): Promise<ISdkModel> =>
      buildFixtureModel(fileURLToPath(new URL(name, fixtures)), ['go']);
    const oauthModel = await buildModelOf('auth-oauth');
    const coreModel = await buildModelOf('client-core');
    const renderMiddleware = ({ client }: ISdkModel): string | null | undefined =>
      profile.renderReadmeSection?.(ReadmeSectionKind.middleware, {
        ...coreModel,
        client,
      });
    const withToken = renderMiddleware(oauthModel);
    const withoutToken = renderMiddleware(coreModel);

    expect(withToken).toContain(`middleware has been applied.\n\n${warning}`);
    expect(withoutToken).toMatch(/middleware has been applied\.$/u);
  });

  it('raises no Note when every block is written', async () => {
    const model = await buildModel(cardsConfig('', readmeExamples));

    expect(
      goWriter
        .inspect(model)
        .warnings.filter(({ code }) => code === 'Unsupported/ReadmeBlockOmitted'),
    ).toEqual([]);
  });

  it("writes a deprecated method and field under L's `Deprecated:` paragraph, the message the `go` entry or the spec's", async () => {
    const v1 = await writeFiles(cardsConfig('', readmeExamples));
    const v2 = await writeFiles(cardsConfig(', enable_v2: true', readmeExamples));

    for (const files of [v1, v2]) {
      expect(files.get('card.go')?.content).toContain(
        '// Deprecated: deprecated\nfunc (r *CardService) Get(',
      );
      expect(files.get('card.go')?.content).not.toContain(
        'Deprecated: deprecated\nfunc (r *CardService) New(',
      );
      expect(files.get('card.go')?.content).toContain('\t// Deprecated: Use name instead.\n\tTier');
    }
    expect(v1.get('card.go')?.content).toContain('\t// Deprecated: deprecated\n\tLegacyID string');
  });

  it("no longer warns that a method's deprecation is not written", async () => {
    const model = await buildModel(cardsConfig('', readmeExamples));

    expect(
      goWriter
        .inspect(model)
        .warnings.filter(({ description }) => description.includes('deprecation')),
    ).toEqual([]);
  });
});
