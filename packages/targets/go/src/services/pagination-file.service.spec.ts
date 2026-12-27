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

const goTestsDirectory = fileURLToPath(new URL('../../test/go-tests/', import.meta.url));
const context = { generatorVersion: '0.0.0-test', sdkJson: null, dependencyReleases: new Map() };
const toolchain = new ToolchainService(new EnvService());
const pageResponse = (item: string, cursors: string): string => `      responses:
        '200':
          description: A page.
          content:
            application/json:
              schema:
                type: object
                required: [data, has_more]
                properties:
                  data: { type: array, items: { $ref: '#/components/schemas/${item}' } }
                  has_more: { type: boolean }
${cursors}`;

/** A spec of paged lists in A's three forms, and the `search` list the refusal cases page by other schemes. */
const pagedSpec = `openapi: 3.0.3
info: { title: Pag API, version: 1.0.0 }
paths:
  /v1/files:
    get:
      operationId: listFiles
      parameters:
        - { name: after_id, in: query, schema: { type: string } }
        - { name: before_id, in: query, schema: { type: string } }
        - { name: limit, in: query, schema: { type: integer } }
${pageResponse(
  'FileMetadata',
  `                  first_id: { type: string, nullable: true }
                  last_id: { type: string, nullable: true }`,
)}
  /v1/skills:
    get:
      operationId: listSkills
      parameters:
        - { name: page, in: query, schema: { type: string } }
${pageResponse('Skill', '                  next_page: { type: string, nullable: true }')}
  /v1/skills/{skill_id}/versions:
    get:
      operationId: listSkillVersions
      parameters:
        - { name: skill_id, in: path, required: true, schema: { type: string } }
        - { name: page_token, in: query, schema: { type: string } }
${pageResponse('SkillVersion', '                  next_page: { type: string, nullable: true }')}
  /v1/search:
    get:
      operationId: listSearch
      parameters:
        - { name: cursor, in: query, schema: { type: string } }
${pageResponse('Hit', '                  next_cursor: { type: string, nullable: true }')}
components:
  schemas:
    FileMetadata: { type: object, required: [id], properties: { id: { type: string } } }
    Skill: { type: object, required: [id], properties: { id: { type: string } } }
    SkillVersion: { type: object, required: [id], properties: { id: { type: string } } }
    Hit: { type: object, required: [id], properties: { id: { type: string } } }
  securitySchemes:
    BearerAuth: { type: http, scheme: bearer }
security:
  - BearerAuth: []
`;

const pageScheme = (name: string, request: string, response: string, extra = ''): string =>
  `  - name: ${name}
    type: cursor
${extra}    request:
${request}
    response:
      data: { type: array, x-stainless-pagination-property: { purpose: items } }
      has_more: { type: boolean, x-stainless-pagination-property: { purpose: has_next_page } }
${response}
`;

const purpose = (name: string, value: string): string =>
  `      ${name}: { type: string, nullable: true, x-stainless-pagination-property: { purpose: ${value} } }`;

/** The config: A's `page`, `token_page` and `page_cursor`, and `continuing_page`, which keeps paging past an empty page. */
const pagedConfig = `organization: { name: pagco }
environments:
  production: https://api.pagco.invalid
client_settings:
  opts:
    api_key: { type: string, read_env: PAGCO_API_KEY, auth: { security_scheme: BearerAuth } }
pagination:
${pageScheme(
  'page',
  `${purpose('before_id', 'previous_cursor_param')}\n${purpose('after_id', 'next_cursor_param')}`,
  `${purpose('first_id', 'previous_cursor_field')}\n${purpose('last_id', 'next_cursor_field')}`,
)}${pageScheme(
  'token_page',
  purpose('page_token', 'next_cursor_param'),
  purpose('next_page', 'next_cursor_field'),
)}${pageScheme('page_cursor', purpose('page', 'next_cursor_param'), purpose('next_page', 'next_cursor_field'))}${pageScheme('continuing_page', purpose('cursor', 'next_cursor_param'), purpose('next_cursor', 'next_cursor_field'), '    continue_on_empty_items: true\n')}resources:
  files:
    models: { file_metadata: FileMetadata }
    methods:
      list: { endpoint: get /v1/files, paginated: page }
  skills:
    models: { skill: Skill }
    methods:
      list: { endpoint: get /v1/skills, paginated: page_cursor }
  versions:
    models: { skill_version: SkillVersion }
    methods:
      list: { endpoint: 'get /v1/skills/{skill_id}/versions', paginated: token_page }
targets:
  go: { package_name: pagco, options: { go_module_path_override: example.invalid/pagco-go, enable_v2: true } }
`;

/**
 * Builds a model of an inline spec and config.
 *
 * @param root - a scratch directory.
 * @param specYaml - the spec.
 * @param configYaml - the config.
 * @returns the model.
 */
async function buildInlineModel(
  root: string,
  specYaml: string,
  configYaml: string,
): Promise<ISdkModel> {
  const directory = mkdtempSync(join(root, 'fixture-'));
  writeFileSync(join(directory, 'openapi.yml'), specYaml);
  writeFileSync(join(directory, 'stainless.yml'), configYaml);
  return buildFixtureModel(directory, ['go']);
}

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

describe('v2 pagination (M5 task 452)', () => {
  const { yamlSourceService } = createSourcePositionsModule();
  const { modelNamingService } = createSdkModelModule(
    createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null)),
    createConfigModule(yamlSourceService),
  );
  const { goWriter } = createGoModule(modelNamingService);
  let root: string;

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-go-pagination-'));
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it(
    'writes the three page types and the paged methods as snapshotted, and the auto-pager walks them in Go',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      requireGoModuleCache(fileURLToPath(new URL('../../../../../', import.meta.url)));
      const model = await buildInlineModel(root, pagedSpec, pagedConfig);
      const files = await goWriter.write(model, context);
      const directory = join(root, 'pagco-v2');
      writeTree(directory, files);
      writeFileSync(
        join(directory, 'pagination_test.go'),
        readFileSync(join(goTestsDirectory, 'pagination_test.go'), 'utf8'),
      );

      expect(goWriter.inspect(model).shapes).toEqual([]);
      expect(
        files.find(({ path }) => path === 'packages/pagination/pagination.go')?.content,
      ).toMatchSnapshot('pagination.go');
      expect(files.find(({ path }) => path === 'version.go')?.content).toMatchSnapshot(
        'version.go',
      );
      expect(files.find(({ path }) => path === 'file.go')?.content).toMatchSnapshot('file.go');
      expect(await goWriter.write(model, context)).toEqual(files);
      expect(listUnformattedGoFiles(toolchain, directory)).toEqual([]);
      await expect(runGoOffline(directory, ['vet', './...'])).resolves.toBeTypeOf('string');
      const output = await runGoOffline(directory, ['test', '-count=1', '-v', './...']);
      expect(output).toContain('--- PASS: TestAutoPagingFollowsTheCursor');
    },
  );

  it("writes a scheme that pages past an empty page in MG's form (MG:pagination.go:91-115@92cc7230, PG-3)", async () => {
    const config = pagedConfig
      .replace('models: { skill: Skill }', 'models: { skill: Skill, hit: Hit }')
      .replace(
        'paginated: page_cursor }',
        `paginated: page_cursor }
      search: { endpoint: get /v1/search, paginated: continuing_page }`,
      );
    const model = await buildInlineModel(root, pagedSpec, config);

    const pagination =
      (await goWriter.write(model, context)).find(
        ({ path }) => path === 'packages/pagination/pagination.go',
      )?.content ?? '';

    expect(goWriter.inspect(model).shapes).toEqual([]);
    expect(pagination).toContain(
      '\t// to fetch\n\tfor len(r.page.Data) == 0 {\n\t\tr.idx = 0\n\t\tr.page, r.err = r.page.GetNextPage()\n',
    );
  });

  it("writes A's cursor pages with has_more on v1 too, forward only (task 1390, U-30)", async () => {
    const model = await buildInlineModel(
      root,
      pagedSpec,
      pagedConfig.replace(', enable_v2: true', ''),
    );
    const { shapes } = goWriter.inspect(model);
    const files = await goWriter.write(model, context);
    const pageFile = files.find(({ path }) => path === 'packages/pagination/pagination.go');

    expect(shapes.filter(({ description }) => description.includes('pagination'))).toEqual([]);
    expect(pageFile?.content).toContain('FirstID string');
    expect(pageFile?.content).not.toContain('"before_id"');
  });

  it('refuses a method named like another one is auto-paging twin', async () => {
    const config = pagedConfig.replace(
      '      list: { endpoint: get /v1/skills, paginated: page_cursor }',
      '      list: { endpoint: get /v1/skills, paginated: page_cursor }\n      list_auto_paging: get /v1/search',
    );
    const model = await buildInlineModel(root, pagedSpec, config);

    expect(
      goWriter
        .inspect(model)
        .shapes.map(({ description }) => description)
        .filter((description) => description.includes('both written as')),
    ).toEqual([
      'resource skills: methods list (auto-paging) and list_auto_paging, both written as ListAutoPaging',
    ]);
  });

  /** The refusals of `config` and `spec` over the paged model, in model order. */
  async function listRefusals(spec: string, config: string): Promise<string[]> {
    const model = await buildInlineModel(root, spec, config);
    return goWriter.inspect(model).shapes.map(({ description }) => description);
  }

  it('writes a previous cursor field without its parameter forward only (task 1391, PG-2)', async () => {
    const refusals = await listRefusals(
      pagedSpec,
      pagedConfig.replace(
        purpose('before_id', 'previous_cursor_param'),
        '      unused: { type: string }',
      ),
    );

    expect(refusals.filter((description) => description.includes('pagination'))).toEqual([]);
  });

  it.each([
    ['v2', pagedConfig],
    ['v1', pagedConfig.replace(', enable_v2: true', '')],
  ])(
    "declares a cursor page's field of no purpose, a plain primitive, and never reads it on %s (task 1378; OG:pagination.go:22-34@a157b3db)",
    async (_surface, config) => {
      const model = await buildInlineModel(
        root,
        pagedSpec,
        config.replace(
          purpose('next_page', 'next_cursor_field'),
          `${purpose('next_page', 'next_cursor_field')}\n      object: { type: string }`,
        ),
      );
      const pageFile = (await goWriter.write(model, context)).find(
        ({ path }) => path === 'packages/pagination/pagination.go',
      );

      expect(
        goWriter
          .inspect(model)
          .shapes.filter(({ description }) => description.includes('pagination')),
      ).toEqual([]);
      expect(pageFile?.content).toMatch(/Object +string +`json:"object/);
      expect(pageFile?.content).not.toContain('r.Object');
    },
  );

  it('refuses a field of no purpose that is not a plain primitive (task 1378)', async () => {
    const refusals = await listRefusals(
      pagedSpec,
      pagedConfig.replace(
        purpose('next_page', 'next_cursor_field'),
        `${purpose('next_page', 'next_cursor_field')}\n      score: { type: number }`,
      ),
    );

    expect(refusals).toContain(
      'method versions.list: pagination scheme token_page: field score of purpose none and type number',
    );
  });

  it('refuses a cursor that is not a string, naming the parameter and the field types', async () => {
    const refusals = await listRefusals(
      pagedSpec.replace(
        '{ name: page, in: query, schema: { type: string } }',
        '{ name: page, in: query, schema: { type: integer } }',
      ),
      pagedConfig.replace(
        purpose('page', 'next_cursor_param'),
        '      page: { type: integer, x-stainless-pagination-property: { purpose: next_cursor_param } }',
      ),
    );

    expect(refusals).toContain(
      'method skills.list: pagination scheme page_cursor: cursor parameter page that is not a string',
    );
  });

  // An object item no model declares is written since task 1434 (`go-page-item-object.process.spec.ts`).
  it('refuses an item that is not a declared object model, nor an object of its own', async () => {
    const refusals = await listRefusals(
      pagedSpec.replace(
        "items: { $ref: '#/components/schemas/Skill' }",
        'items: { type: object, additionalProperties: { type: string } }',
      ),
      pagedConfig,
    );

    expect(refusals).toContain(
      'method skills.list: pagination of an item that is not a declared object model',
    );
  });

  it.each(['raw', 'cfg', 'pagination'])(
    'refuses a path argument named %s, which the paged body declares itself',
    async (name) => {
      const refusals = await listRefusals(
        pagedSpec.replace('{skill_id}', `{${name}}`).replace('name: skill_id', `name: ${name}`),
        pagedConfig.replace('/v1/skills/{skill_id}/versions', `/v1/skills/{${name}}/versions`),
      );

      expect(
        refusals.filter((description) => description.includes(`the name ${name}`)),
      ).toHaveLength(1);
    },
  );

  it('refuses two schemes whose page-package names clash', async () => {
    const config = pagedConfig.replace(
      'resources:',
      `${pageScheme('page_auto_pager', purpose('page', 'next_cursor_param'), purpose('next_page', 'next_cursor_field'))}resources:`,
    );
    const refusals = await listRefusals(pagedSpec, config);

    expect(refusals).toContain(
      'the name PageAutoPager in package pagination, declared by pagination scheme Page and pagination scheme PageAutoPager',
    );
  });

  it('refuses a response field nested two levels, naming the field (task 1397 writes one level)', async () => {
    const [head = '', tail = ''] = pagedSpec.split('operationId: listSkillVersions');
    const spec = `${head}operationId: listSkillVersions${tail.replace(
      'next_page: { type: string, nullable: true }',
      'page_info: { type: object, properties: { links: { type: object, properties: { next_page: { type: string, nullable: true } } } } }',
    )}`;
    const [configHead = '', configTail = ''] = pagedConfig.split('  - name: token_page\n');
    const nested = `      page_info:
        type: object
        properties:
          links:
            type: object
            properties:
              next_page: { type: string, nullable: true, x-stainless-pagination-property: { purpose: next_cursor_field } }`;
    const config = `${configHead}  - name: token_page\n${configTail.replace(
      purpose('next_page', 'next_cursor_field'),
      nested,
    )}`;

    expect(await listRefusals(spec, config)).toContain(
      'method versions.list: pagination scheme token_page: field next_page is nested or per item',
    );
  });
});
