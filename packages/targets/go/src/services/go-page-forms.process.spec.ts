import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule, type ISdkModel, PaginationKind } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { EnvService, ToolchainService } from '../../../../core/src/index.js';
import { goColdBuildTimeoutMs } from '../../../../../test/support/go-build-limit.mjs';
import { listUnformattedGoFiles } from '../../../../../test/support/gofmt-check.mjs';
import { requireGoModuleCache } from '../../../../../tools/seed-go-modules.mjs';
import { buildFixtureModel } from '../../test/fixture-model.js';
import { runGoOffline } from '../../test/go-process.js';
import { toHeaderIntegers } from '../constants/go-page-field.constant.js';
import { createGoModule } from '../go.module.js';

const repositoryRoot = fileURLToPath(new URL('../../../../../', import.meta.url));
const fixturesDirectory = join(repositoryRoot, 'packages/conformance/fixtures');
const toolchain = new ToolchainService(new EnvService());
const context = { generatorVersion: '0.0.0-test', sdkJson: null, dependencyReleases: new Map() };

/** One page form: what it is, the fixture it edits and the edits, each a `[from, to]` pair. */
interface IPageFormCase {
  form: string;
  fixture: string;
  edits: ReadonlyArray<readonly [string, string]>;
}

/**
 * The written page forms no conformance fixture holds (review of tasks 1389 to 1396), each a
 * single-scheme fixture with its spec and config edited: the edits are `[from, to]` pairs applied
 * once to `openapi.yml` and `stainless.yml`.
 */
const pageForms: readonly IPageFormCase[] = [
  {
    form: 'a v1 previous cursor with no has_next_page (SL:pagination.go:1123-1162@ae48daa2)',
    fixture: 'pagination-cursor-page',
    edits: [
      [
        '        - { name: after, in: query, schema: { type: string } }\n',
        '        - { name: after, in: query, schema: { type: string } }\n        - { name: before, in: query, schema: { type: string } }\n',
      ],
      [
        '                  has_more: { type: boolean }\n',
        '                  previous_cursor: { type: string, nullable: true }\n',
      ],
      [
        '      after: { type: string, x-stainless-pagination-property: { purpose: next_cursor_param } }\n',
        '      after: { type: string, x-stainless-pagination-property: { purpose: next_cursor_param } }\n      before: { type: string, x-stainless-pagination-property: { purpose: previous_cursor_param } }\n',
      ],
      [
        '      has_more: { type: boolean, x-stainless-pagination-property: { purpose: has_next_page } }\n',
        '      previous_cursor:\n        { type: string, x-stainless-pagination-property: { purpose: previous_cursor_field } }\n',
      ],
    ],
  },
  {
    form: 'a page_number page with a current page field (XG:65@f400f98a; v1 U-31)',
    fixture: 'pagination-page-number',
    edits: [
      [
        '                  total_pages: { type: integer }\n',
        '                  total_pages: { type: integer }\n                  current_page: { type: integer }\n',
      ],
      [
        '        { type: integer, x-stainless-pagination-property: { purpose: total_page_count_field } }\n',
        '        { type: integer, x-stainless-pagination-property: { purpose: total_page_count_field } }\n      current_page:\n        { type: integer, x-stainless-pagination-property: { purpose: current_page_number_field } }\n',
      ],
    ],
  },
  {
    form: 'an offset page with its total in an integer header (U-33)',
    fixture: 'pagination-offset',
    edits: [
      [
        '{ purpose: offset_total_count_field } }',
        '{ purpose: offset_total_count_field, from_header: X-Total-Count } }',
      ],
    ],
  },
  {
    form: 'an offset page with a start field (FG:pagination.go:211-255@088c68e8; v2 U-32)',
    fixture: 'pagination-offset',
    edits: [
      [
        '                  total: { type: integer }\n',
        '                  total: { type: integer }\n                  start: { type: integer }\n',
      ],
      [
        '        { type: integer, x-stainless-pagination-property: { purpose: offset_total_count_field } }\n',
        '        { type: integer, x-stainless-pagination-property: { purpose: offset_total_count_field } }\n      start:\n        { type: integer, x-stainless-pagination-property: { purpose: offset_count_start_field } }\n',
      ],
    ],
  },
  {
    form: "an offset page with its total in a holder (GG's OffsetPageCDNLogs, GG:pagination.go:961-1030@b5bb6af9)",
    fixture: 'pagination-offset',
    edits: [
      [
        '                  total: { type: integer }\n',
        '                  meta: { type: object, properties: { count: { type: integer } } }\n',
      ],
      [
        '      total:\n        { type: integer, x-stainless-pagination-property: { purpose: offset_total_count_field } }\n',
        '      meta:\n        type: object\n        properties:\n          count:\n            { type: integer, x-stainless-pagination-property: { purpose: offset_total_count_field } }\n',
      ],
    ],
  },
  {
    form: "a page_number page with its items and total in holders (CG's V4PagePagination, CG:pagination.go:17-110@08b721e2)",
    fixture: 'pagination-page-number',
    edits: [
      ['                required: [data]\n', '                required: [result]\n'],
      [
        "                  data: { type: array, items: { $ref: '#/components/schemas/Invoice' } }\n                  total_pages: { type: integer }\n",
        "                  result:\n                    type: object\n                    properties:\n                      items: { type: array, items: { $ref: '#/components/schemas/Invoice' } }\n                  result_info: { type: object, properties: { total_pages: { type: integer } } }\n",
      ],
      [
        '      data: { type: array, x-stainless-pagination-property: { purpose: items } }\n      total_pages:\n        { type: integer, x-stainless-pagination-property: { purpose: total_page_count_field } }\n',
        '      result:\n        type: object\n        properties:\n          items: { type: array, x-stainless-pagination-property: { purpose: items } }\n      result_info:\n        type: object\n        properties:\n          total_pages:\n            { type: integer, x-stainless-pagination-property: { purpose: total_page_count_field } }\n',
      ],
    ],
  },
  {
    form: "a page_number page with Honcho's total and size, fields with no purpose (OG:pagination.go:22-34@a157b3db; CG:pagination.go:312-327@08b721e2)",
    fixture: 'pagination-page-number',
    edits: [
      [
        '                  total_pages: { type: integer }\n',
        '                  total: { type: integer }\n                  total_pages: { type: integer }\n                  size: { type: integer }\n',
      ],
      [
        '      data: { type: array, x-stainless-pagination-property: { purpose: items } }\n',
        '      total: { type: integer }\n      data: { type: array, x-stainless-pagination-property: { purpose: items } }\n',
      ],
      [
        '        { type: integer, x-stainless-pagination-property: { purpose: total_page_count_field } }\n',
        '        { type: integer, x-stainless-pagination-property: { purpose: total_page_count_field } }\n      size: { type: integer }\n',
      ],
    ],
  },
  {
    form: "a page_number page with fields of no purpose in its holder (CG's Count and PerPage, CG:pagination.go:312-327@08b721e2)",
    fixture: 'pagination-page-number',
    edits: [
      [
        '                  total_pages: { type: integer }\n',
        '                  result_info:\n                    type: object\n                    properties:\n                      count: { type: integer }\n                      total_pages: { type: integer }\n                      per_page: { type: integer }\n',
      ],
      [
        '      total_pages:\n        { type: integer, x-stainless-pagination-property: { purpose: total_page_count_field } }\n',
        '      result_info:\n        type: object\n        properties:\n          count: { type: integer }\n          total_pages:\n            { type: integer, x-stainless-pagination-property: { purpose: total_page_count_field } }\n          per_page: { type: integer }\n',
      ],
    ],
  },
  {
    form: 'a cursor page past empty pages with has_next_page (no pin, UNCONFIRMED; review of task 1398, m-4)',
    fixture: 'pagination-continue-on-empty',
    edits: [
      [
        '                  next_cursor: { type: string, nullable: true }\n',
        '                  next_cursor: { type: string, nullable: true }\n                  has_more: { type: boolean }\n',
      ],
      [
        '      next_cursor: { type: string, x-stainless-pagination-property: { purpose: next_cursor_field } }\n',
        '      next_cursor: { type: string, x-stainless-pagination-property: { purpose: next_cursor_field } }\n      has_more: { type: boolean, x-stainless-pagination-property: { purpose: has_next_page } }\n',
      ],
    ],
  },
];

/** Each page form on each surface, by `<form>@<surface>`. */
const pageFormCells = pageForms.flatMap(({ form, fixture, edits }) =>
  ['v1', 'v2'].map((surface) => [`${form} @${surface}`, fixture, edits, surface] as const),
);

describe('the Go page forms no conformance fixture holds, written whole and built (F23)', () => {
  const { yamlSourceService } = createSourcePositionsModule();
  const { modelNamingService } = createSdkModelModule(
    createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null)),
    createConfigModule(yamlSourceService),
  );
  const { goWriter } = createGoModule(modelNamingService);
  let root: string;

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-go-page-forms-'));
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  /**
   * Copies a fixture, applies the edits to its spec and config, and swaps its TypeScript target for
   * a Go one on a surface.
   *
   * @param fixture - the fixture's directory name.
   * @param edits - the `[from, to]` pairs, each found exactly once in one of the two files.
   * @param surface - `v1` or `v2`.
   * @returns the model.
   */
  async function buildModel(
    fixture: string,
    edits: ReadonlyArray<readonly [string, string]>,
    surface: string,
  ): Promise<ISdkModel> {
    const directory = mkdtempSync(join(root, 'fixture-'));
    cpSync(join(fixturesDirectory, fixture), directory, { recursive: true });
    const files = ['openapi.yml', 'stainless.yml'].map((name) => join(directory, name));
    const sources = files.map((path) => readFileSync(path, 'utf8'));
    for (const [from, to] of edits) {
      const index = sources.findIndex((source) => source.split(from).length === 2);
      expect(index, from).toBeGreaterThanOrEqual(0);
      sources[index] = (sources[index] ?? '').replace(from, to);
    }
    const options = surface === 'v2' ? ', enable_v2: true' : '';
    sources[1] = (sources[1] ?? '').replace(
      /targets:[\s\S]*$/,
      `targets:\n  go: { package_name: pageforms, options: { go_module_path_override: example.invalid/page-forms-go${options} } }\n`,
    );
    files.forEach((path, index) => writeFileSync(path, sources[index] ?? ''));
    return buildFixtureModel(directory, ['go']);
  }

  it.each(pageFormCells)(
    'writes %s whole, its page file as snapshotted, gofmt-canonical, vetted and built',
    { timeout: goColdBuildTimeoutMs },
    async (_cell, fixture, edits, surface) => {
      requireGoModuleCache(repositoryRoot);
      const model = await buildModel(fixture, edits, surface);
      const files = await goWriter.write(model, context);
      const directory = mkdtempSync(join(root, 'sdk-'));
      for (const file of files) {
        mkdirSync(dirname(join(directory, file.path)), { recursive: true });
        writeFileSync(join(directory, file.path), file.content);
      }

      expect(goWriter.inspect(model).shapes).toEqual([]);
      expect(
        files.find(({ path }) => path === 'packages/pagination/pagination.go')?.content,
      ).toMatchSnapshot();
      expect(listUnformattedGoFiles(toolchain, directory)).toEqual([]);
      await expect(runGoOffline(directory, ['vet', './...'])).resolves.toBeTypeOf('string');
      await expect(runGoOffline(directory, ['build', './...'])).resolves.toBeTypeOf('string');
    },
  );

  it('parses an integer header only for a kind that reads it, so no local goes unused (U-33)', async () => {
    const { fixture = '', edits = [] } = pageForms[2] ?? {};
    const [scheme] = (await buildModel(fixture, edits, 'v2')).paginationSchemes;
    const toName = (wireName: string): string => wireName.toUpperCase();

    expect(scheme === undefined ? [] : toHeaderIntegers(scheme, toName)).toEqual([
      { localName: 'headerTOTAL', headerName: 'X-Total-Count' },
    ]);
    expect(
      scheme === undefined
        ? []
        : toHeaderIntegers({ ...scheme, kind: PaginationKind.cursor }, toName),
    ).toEqual([]);
  });
});
