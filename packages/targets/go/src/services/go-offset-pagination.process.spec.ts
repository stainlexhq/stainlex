import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule, type ISdkModel } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import type { IOutputFile } from '@stainlex/writer-kit';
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
const toolchain = new ToolchainService(new EnvService());
const context = { generatorVersion: '0.0.0-test', sdkJson: null, dependencyReleases: new Map() };

/** GG's page file (gcore-go, Go v2), read from the reference cache when it is seeded. */
const gcorePagination = join(
  repositoryRoot,
  'test/reference/.cache/gcore-go-b5bb6af9-source/packages/pagination/pagination.go',
);

/**
 * Cuts `OffsetPage` and its auto-pager out of a page file: from the page's declaration to the end of
 * the auto-pager's `Index`.
 *
 * @param source - a page file.
 * @returns the declarations.
 */
function cutOffsetPage(source: string): string {
  const start = source.indexOf('type OffsetPage[T any] struct {');
  const endMarker = 'func (r *OffsetPageAutoPager[T]) Index() int {\n\treturn r.run\n}\n';
  return source.slice(start, source.indexOf(endMarker, start) + endMarker.length);
}

/** Spotify's `GET /albums` in small (test/fixtures/openapi/spotify/openapi.yml): an offset page. */
const offsetSpec = `openapi: 3.0.3
info: { title: Albums API, version: 1.0.0 }
paths:
  /albums:
    get:
      operationId: listAlbums
      parameters:
        - { name: offset, in: query, schema: { type: integer } }
        - { name: limit, in: query, schema: { type: integer } }
      responses:
        '200':
          description: A page of albums.
          content:
            application/json:
              schema:
                type: object
                required: [items, total]
                properties:
                  items: { type: array, items: { $ref: '#/components/schemas/Album' } }
                  total: { type: integer }
components:
  schemas:
    Album:
      type: object
      required: [id]
      properties:
        id: { type: string }
`;

/** Spotify's tuned scheme (test/fixtures/openapi/spotify/stainless.yml:16-24), on v1. */
const offsetConfig = `organization: { name: offco }
environments:
  production: https://api.albums.invalid
pagination:
  - name: offset_page
    type: offset
    request:
      offset: { type: integer, x-stainless-pagination-property: { purpose: offset_count_param } }
      limit: { type: integer }
    response:
      items: { type: array, x-stainless-pagination-property: { purpose: items } }
      total: { type: integer, x-stainless-pagination-property: { purpose: offset_total_count_field } }
resources:
  albums:
    models: { album: Album }
    methods:
      list: { endpoint: get /albums, paginated: offset_page }
targets:
  go: { package_name: offco, options: { go_module_path_override: example.invalid/offco-go } }
`;

/** The same config on v2. */
const offsetV2Config = offsetConfig.replace('offco-go }', 'offco-go, enable_v2: true }');

/**
 * Writes files under a directory.
 *
 * @param directory - the root.
 * @param files - the files.
 */
function writeTree(directory: string, files: readonly IOutputFile[]): void {
  for (const file of files) {
    mkdirSync(dirname(join(directory, file.path)), { recursive: true });
    writeFileSync(join(directory, file.path), file.content);
  }
}

describe('offset pagination on both Go surfaces (M18 task 1336, G8, U-3)', () => {
  const { yamlSourceService } = createSourcePositionsModule();
  const { modelNamingService } = createSdkModelModule(
    createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null)),
    createConfigModule(yamlSourceService),
  );
  const { goWriter } = createGoModule(modelNamingService);
  let root: string;

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-go-offset-'));
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  /**
   * Builds the model of the offset spec and a config.
   *
   * @param specYaml - the spec.
   * @param configYaml - the config.
   * @returns the model.
   */
  async function buildModel(specYaml: string, configYaml: string): Promise<ISdkModel> {
    const directory = mkdtempSync(join(root, 'fixture-'));
    writeFileSync(join(directory, 'openapi.yml'), specYaml);
    writeFileSync(join(directory, 'stainless.yml'), configYaml);
    return buildFixtureModel(directory, ['go']);
  }

  /**
   * Writes the SDK of a config with the offset Go test beside it, gofmt-checks it, vets it and runs
   * the test offline.
   *
   * @param configYaml - the config.
   * @param name - the SDK's directory name.
   * @param testFile - the Go test file run beside it.
   * @returns the test output.
   */
  async function writeAndRun(
    configYaml: string,
    name: string,
    testFile = 'offset_pagination_test.go',
  ): Promise<string> {
    const model = await buildModel(offsetSpec, configYaml);
    const directory = join(root, name);
    writeTree(directory, await goWriter.write(model, context));
    writeFileSync(
      join(directory, testFile),
      readFileSync(join(goTestsDirectory, testFile), 'utf8'),
    );
    expect(listUnformattedGoFiles(toolchain, directory)).toEqual([]);
    await expect(runGoOffline(directory, ['vet', './...'])).resolves.toBeTypeOf('string');
    return runGoOffline(directory, ['test', '-count=1', '-v', '.']);
  }

  it.each([
    ['v1', offsetConfig],
    ['v2', offsetV2Config],
  ])('writes OffsetPage and its auto-pager on %s as snapshotted', async (_surface, config) => {
    const model = await buildModel(offsetSpec, config);
    const files = await goWriter.write(model, context);
    const pagination =
      files.find(({ path }) => path === 'packages/pagination/pagination.go')?.content ?? '';

    expect(goWriter.inspect(model).shapes).toEqual([]);
    expect(pagination).toContain('type OffsetPage[T any] struct {');
    expect(pagination).toContain('type OffsetPageAutoPager[T any] struct {');
    expect(pagination).toContain(
      '\tif next < r.Total && next != 0 {\n\t\terr = cfg.Apply(option.WithQuery("offset", strconv.FormatInt(next, 10)))\n',
    );
    expect(pagination).toMatchSnapshot('pagination.go');
    expect(files.find(({ path }) => path === 'album.go')?.content).toMatchSnapshot('album.go');
  });

  it('writes an offset page with no total or with a start field, and refuses a total that is not an integer (task 1395)', async () => {
    const totalLine =
      '      total: { type: integer, x-stainless-pagination-property: { purpose: offset_total_count_field } }\n';
    const cases: ReadonlyArray<readonly [string, string]> = [
      [offsetSpec, offsetConfig.replace(totalLine, '')],
      [
        offsetSpec.replace(
          '                  total: { type: integer }\n',
          '                  total: { type: integer }\n                  start: { type: integer }\n',
        ),
        offsetConfig.replace(
          totalLine,
          `${totalLine}      start: { type: integer, x-stainless-pagination-property: { purpose: offset_count_start_field } }\n`,
        ),
      ],
      [
        offsetSpec.replace('total: { type: integer }', 'total: { type: string }'),
        offsetConfig.replace('total: { type: integer,', 'total: { type: string,'),
      ],
    ];
    const listRefusals = (isV2: boolean): Promise<string[][]> =>
      Promise.all(
        cases.map(async ([spec, config]) => {
          const surfaceConfig = isV2
            ? config.replace('offco-go }', 'offco-go, enable_v2: true }')
            : config;
          const model = await buildModel(spec, surfaceConfig);
          return goWriter.inspect(model).shapes.map(({ description }) => description);
        }),
      );
    const [startSpec, startConfig] = cases[1] ?? ['', ''];
    const startModel = await buildModel(startSpec, startConfig);
    const startPage =
      (await goWriter.write(startModel, context)).find(
        ({ path }) => path === 'packages/pagination/pagination.go',
      )?.content ?? '';

    const scheme = 'method albums.list: pagination scheme offset_page';
    expect(await listRefusals(true)).toEqual([
      [],
      [],
      [`${scheme}: total field total that is not an integer`],
    ]);
    const v1Refusals = await listRefusals(false);
    expect(v1Refusals.map((descriptions) => descriptions.length)).toEqual([0, 0, 1]);
    expect(v1Refusals[2]?.[0]).toContain(`${scheme} on v1, a offset page`);
    expect(startPage).toContain('\toffset := r.Start\n');
  });

  it.skipIf(!existsSync(gcorePagination))(
    "writes GG's OffsetPage and OffsetPageAutoPager from its scheme (GG:pagination.go:124-230@b5bb6af9)",
    async () => {
      const gcoreConfig = offsetV2Config
        .replace('      limit: { type: integer }\n', '')
        .replace('      items: { type: array,', '      results: { type: array,')
        .replace('      total: { type: integer,', '      count: { type: integer,');
      const gcoreSpec = offsetSpec
        .replace('required: [items, total]', 'required: [results, count]')
        .replace(
          '                  items: { type: array',
          '                  results: { type: array',
        )
        .replace(
          '                  total: { type: integer }',
          '                  count: { type: integer }',
        );
      const files = await goWriter.write(await buildModel(gcoreSpec, gcoreConfig), context);
      const generated =
        files.find(({ path }) => path === 'packages/pagination/pagination.go')?.content ?? '';

      // GG tags its total `api:"required"`; stainlex's v2 page fields keep A's rule of no required
      // tag (`PaginationFileService.toTag`), as GG's config is not pinned (UNCONFIRMED).
      const pinned = readFileSync(gcorePagination, 'utf8').replace(
        '`json:"count" api:"required"`',
        '`json:"count"`',
      );
      expect(cutOffsetPage(generated)).toBe(cutOffsetPage(pinned));
    },
  );

  it(
    'walks the offset pages in Go on v1: stops on the total and on an empty page (F13)',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      requireGoModuleCache(repositoryRoot);
      const output = await writeAndRun(offsetConfig, 'v1');

      expect(output).toContain('--- PASS: TestOffsetPagingStopsOnTheTotal');
      expect(output).toContain('--- PASS: TestOffsetPagingStopsOnAnEmptyPage');
    },
  );

  it(
    'walks the offset pages in Go on v2: stops on the total and on an empty page (F13)',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      requireGoModuleCache(repositoryRoot);
      const output = await writeAndRun(offsetV2Config, 'v2');

      expect(output).toContain('--- PASS: TestOffsetPagingStopsOnTheTotal');
      expect(output).toContain('--- PASS: TestOffsetPagingStopsOnAnEmptyPage');
    },
  );

  it.each([
    ['v1', offsetConfig],
    ['v2', offsetV2Config],
  ])(
    'walks the offset pages with no total in Go on %s: stops on an empty page (task 1395)',
    { timeout: goColdBuildTimeoutMs },
    async (surface, config) => {
      requireGoModuleCache(repositoryRoot);
      const noTotalConfig = config.replace(
        '      total: { type: integer, x-stainless-pagination-property: { purpose: offset_total_count_field } }\n',
        '',
      );
      const output = await writeAndRun(
        noTotalConfig,
        `${surface}-no-total`,
        'offset_no_total_pagination_test.go',
      );

      expect(output).toContain('--- PASS: TestOffsetPagingWithNoTotalStopsOnAnEmptyPage');
    },
  );
});
