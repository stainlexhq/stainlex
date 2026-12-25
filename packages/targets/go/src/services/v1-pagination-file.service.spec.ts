import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule, type ISdkModel } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { type IOutputFile } from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { EnvService, ToolchainService } from '../../../../core/src/index.js';
import { goColdBuildTimeoutMs } from '../../../../../test/support/go-build-limit.mjs';
import { listUnformattedGoFiles } from '../../../../../test/support/gofmt-check.mjs';
import { requireGoModuleCache } from '../../../../../tools/seed-go-modules.mjs';
import { buildFixtureModel } from '../../test/fixture-model.js';
import { runGoOffline } from '../../test/go-process.js';
import { createGoModule } from '../go.module.js';

const repositoryRoot = fileURLToPath(new URL('../../../../../', import.meta.url));
const goTestsDirectory = fileURLToPath(new URL('../../test/go-tests/', import.meta.url));
const context = { generatorVersion: '0.0.0-test', sdkJson: null, dependencyReleases: new Map() };
const toolchain = new ToolchainService(new EnvService());

/** A `200` response of one object schema. */
const pageResponse = (schema: string): string => `      responses:
        '200':
          description: A page.
          content:
            application/json:
              schema:
${schema}`;

/** A list in each v1 page form: L's `cursor_id` cards, K's top-level channels, K's nested entries. */
const listsSpec = `openapi: 3.0.3
info: { title: Lis API, version: 1.0.0 }
paths:
  /v1/cards:
    get:
      operationId: listCards
      parameters:
        - { name: starting_after, in: query, schema: { type: string } }
        - { name: limit, in: query, schema: { type: integer } }
${pageResponse(`                type: object
                required: [data, has_more]
                properties:
                  data: { type: array, items: { $ref: '#/components/schemas/Card' } }
                  has_more: { type: boolean }`)}
  /v1/channels:
    get:
      operationId: listChannels
      parameters:
        - { name: cursor, in: query, schema: { type: string } }
${pageResponse(`                type: object
                properties:
                  channels: { type: array, items: { $ref: '#/components/schemas/Channel' } }
                  next_cursor: { type: string }
                  has_more: { type: boolean }`)}
  /v1/entries:
    get:
      operationId: listEntries
      parameters:
        - { name: after, in: query, schema: { type: string } }
${pageResponse(`                type: object
                properties:
                  entries: { type: array, items: { $ref: '#/components/schemas/Entry' } }
                  page_info: { type: object, properties: { after: { type: string } } }`)}
components:
  schemas:
    Card: { type: object, required: [id], properties: { id: { type: string } } }
    Channel: { type: object, required: [id], properties: { id: { type: string } } }
    Entry: { type: object, required: [id], properties: { id: { type: string } } }
  securitySchemes:
    BearerAuth: { type: http, scheme: bearer }
security:
  - BearerAuth: []
`;

/** The config: L's `cursor_page`, K's `slack_channels_cursor` and K's `entries_cursor`, on v1. */
const listsConfig = `organization: { name: lisco }
environments:
  production: https://api.lisco.invalid
client_settings:
  opts:
    api_key: { type: string, read_env: LISCO_API_KEY, auth: { security_scheme: BearerAuth } }
pagination:
  - name: cursor_page
    type: cursor_id
    request:
      starting_after: { type: string, x-stainless-pagination-property: { purpose: next_cursor_id_param } }
    response:
      data:
        type: array
        x-stainless-pagination-property: { purpose: items }
        items:
          type: object
          properties:
            id: { type: string, x-stainless-pagination-property: { purpose: cursor_item_id } }
      has_more: { type: boolean, x-stainless-pagination-property: { purpose: has_next_page, required: true } }
  - name: slack_channels_cursor
    type: cursor
    request:
      cursor: { type: string, x-stainless-pagination-property: { purpose: next_cursor_param } }
    response:
      next_cursor: { type: string, x-stainless-pagination-property: { purpose: next_cursor_field } }
      channels: { type: array, x-stainless-pagination-property: { purpose: items } }
  - name: entries_cursor
    type: cursor
    request:
      after: { type: string, x-stainless-pagination-property: { purpose: next_cursor_param } }
    response:
      entries: { type: array, x-stainless-pagination-property: { purpose: items } }
      page_info:
        type: object
        properties:
          after: { type: string, x-stainless-pagination-property: { purpose: next_cursor_field } }
resources:
  cards:
    models: { card: Card }
    methods:
      list: { endpoint: get /v1/cards, paginated: cursor_page }
  channels:
    models: { channel: Channel }
    methods:
      list: { endpoint: get /v1/channels, paginated: slack_channels_cursor }
  entries:
    models: { entry: Entry }
    methods:
      list: { endpoint: get /v1/entries, paginated: entries_cursor }
targets:
  go: { package_name: lisco, options: { go_module_path_override: example.invalid/lisco-go } }
`;

/**
 * Writes files under a directory.
 *
 * @param directory - the SDK's root.
 * @param files - the files.
 */
function writeTree(directory: string, files: readonly IOutputFile[]): void {
  for (const file of files) {
    mkdirSync(dirname(join(directory, file.path)), { recursive: true });
    writeFileSync(join(directory, file.path), file.content);
  }
}

describe('v1 pagination (M5 task 464-P)', () => {
  const { yamlSourceService } = createSourcePositionsModule();
  const { modelNamingService } = createSdkModelModule(
    createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null)),
    createConfigModule(yamlSourceService),
  );
  const { goWriter } = createGoModule(modelNamingService);
  let root: string;

  /**
   * Builds the model of the lists spec under a config.
   *
   * @param configYaml - the config.
   * @param specYaml - the spec, the lists spec by default.
   * @returns the model.
   */
  async function buildModel(configYaml: string, specYaml = listsSpec): Promise<ISdkModel> {
    const directory = mkdtempSync(join(root, 'fixture-'));
    writeFileSync(join(directory, 'openapi.yml'), specYaml);
    writeFileSync(join(directory, 'stainless.yml'), configYaml);
    return buildFixtureModel(directory, ['go']);
  }

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-go-v1-pagination-'));
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it(
    'writes the three v1 page forms and their paged methods as snapshotted, and each auto-pager walks its pages in Go',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      requireGoModuleCache(repositoryRoot);
      const model = await buildModel(listsConfig);
      const files = await goWriter.write(model, context);
      const directory = join(root, 'lisco-v1');
      writeTree(directory, files);
      writeFileSync(
        join(directory, 'v1_pagination_test.go'),
        readFileSync(join(goTestsDirectory, 'v1_pagination_test.go'), 'utf8'),
      );

      expect(goWriter.inspect(model).shapes).toEqual([]);
      expect(
        files.find(({ path }) => path === 'packages/pagination/pagination.go')?.content,
      ).toMatchSnapshot('pagination.go');
      expect(files.find(({ path }) => path === 'card.go')?.content).toMatchSnapshot('card.go');
      expect(await goWriter.write(model, context)).toEqual(files);
      expect(listUnformattedGoFiles(toolchain, directory)).toEqual([]);
      await expect(runGoOffline(directory, ['vet', './...'])).resolves.toBeTypeOf('string');
      const output = await runGoOffline(directory, ['test', '-count=1', '-v', './...']);
      expect(output).toContain('--- PASS: TestV1AutoPagingFollowsEachCursor');
    },
  );

  it.each([
    {
      form: 'a request field with no purpose, listed before the cursor (limit)',
      edit: (config: string): string =>
        config.replace(
          '      starting_after: { type: string, x-stainless-pagination-property: { purpose: next_cursor_id_param } }\n',
          '      limit: { type: integer }\n      starting_after: { type: string, x-stainless-pagination-property: { purpose: next_cursor_id_param } }\n',
        ),
      description:
        "method cards.list: pagination scheme cursor_page on v1, a cursor_id page in a form no pinned v1 Go SDK shows whole (v1 writes L's forward cursor_id page (L:pagination.go:14-121@008aeaf), K's next-cursor pages (K:pagination.go:13-133, 255-354@4b86a0d) and an offset page with a total)",
    },
    {
      form: "K's nested query parameter (query_options.cursor, K:pagination.go:289@4b86a0d)",
      edit: (config: string): string =>
        config.replace(
          '      cursor: { type: string, x-stainless-pagination-property: { purpose: next_cursor_param } }\n',
          '      query_options:\n        type: object\n        properties:\n          cursor: { type: string, x-stainless-pagination-property: { purpose: next_cursor_param } }\n',
        ),
      description:
        "method channels.list: pagination scheme slack_channels_cursor on v1, a cursor page in a form no pinned v1 Go SDK shows whole (v1 writes L's forward cursor_id page (L:pagination.go:14-121@008aeaf), K's next-cursor pages (K:pagination.go:13-133, 255-354@4b86a0d) and an offset page with a total)",
    },
    {
      form: 'a response field with no purpose that is not a plain primitive (task 1378)',
      edit: (config: string): string =>
        config.replace(
          '      next_cursor: { type: string, x-stainless-pagination-property: { purpose: next_cursor_field } }\n',
          '      next_cursor: { type: string, x-stainless-pagination-property: { purpose: next_cursor_field } }\n      score: { type: number }\n',
        ),
      description:
        "method channels.list: pagination scheme slack_channels_cursor on v1, a cursor page in a form no pinned v1 Go SDK shows whole (v1 writes L's forward cursor_id page (L:pagination.go:14-121@008aeaf), K's next-cursor pages (K:pagination.go:13-133, 255-354@4b86a0d) and an offset page with a total)",
    },
  ])('refuses $form on v1 as an evidence gap owned by phase 3', async ({ edit, description }) => {
    const { shapes } = goWriter.inspect(await buildModel(edit(listsConfig)));

    expect(shapes.filter((shape) => shape.description.includes('pagination'))).toEqual([
      expect.objectContaining({ owner: 'phase 4, re-check on new evidence', description }),
    ]);
  });

  it("refuses a v1 scheme whose page is named like another page's holder struct (review of task 1397, I-2)", async () => {
    const config = listsConfig
      .replace('  - name: slack_channels_cursor\n', '  - name: entries_cursor_page_info\n')
      .replace('paginated: slack_channels_cursor }', 'paginated: entries_cursor_page_info }');
    const { shapes } = goWriter.inspect(await buildModel(config));

    expect(shapes).toContainEqual(
      expect.objectContaining({
        description:
          'the name EntriesCursorPageInfo in package pagination, declared by pagination scheme EntriesCursorPageInfo and pagination scheme EntriesCursor',
        userPhrase: 'two parts of the SDK would have the same Go name',
      }),
    );
  });

  it.each([
    {
      form: "a page field named like its metadata struct's ExtraFields",
      from: '      next_cursor: { type: string,',
      to: '      extra_fields: { type: string,',
      scope: 'type SlackChannelsCursor',
      source: 'SlackChannelsCursor',
    },
    {
      form: "a holder field named like its metadata struct's ExtraFields",
      from: '          after: { type: string,',
      to: '          extra_fields: { type: string,',
      scope: 'type EntriesCursorPageInfo',
      source: 'EntriesCursor',
    },
  ])('refuses $form on v1 (review r1 m-1)', async ({ from, to, scope, source }) => {
    const { shapes } = goWriter.inspect(await buildModel(listsConfig.replace(from, to)));

    expect(shapes).toContainEqual(
      expect.objectContaining({
        description: `the name ExtraFields in ${scope}, declared by pagination scheme ${source} and pagination scheme ${source}`,
        userPhrase: 'two parts of the SDK would have the same Go name',
      }),
    );
  });

  it('refuses an item id nested in the item on v1 as an evidence gap owned by phase 3', async () => {
    const nestedIdSpec = listsSpec.replace(
      '    Card: { type: object, required: [id], properties: { id: { type: string } } }',
      '    Card: { type: object, properties: { meta: { type: object, properties: { id: { type: string } } } } }',
    );
    const config = listsConfig.replace(
      '            id: { type: string, x-stainless-pagination-property: { purpose: cursor_item_id } }\n',
      '            meta:\n              type: object\n              properties:\n                id: { type: string, x-stainless-pagination-property: { purpose: cursor_item_id } }\n',
    );
    const { shapes } = goWriter.inspect(await buildModel(config, nestedIdSpec));

    expect(shapes.filter((shape) => shape.description.includes('pagination'))).toEqual([
      expect.objectContaining({
        owner: 'phase 4, re-check on new evidence',
        description:
          "method cards.list: pagination scheme cursor_page on v1, a cursor_id page in a form no pinned v1 Go SDK shows whole (v1 writes L's forward cursor_id page (L:pagination.go:14-121@008aeaf), K's next-cursor pages (K:pagination.go:13-133, 255-354@4b86a0d) and an offset page with a total)",
      }),
    ]);
  });
});
