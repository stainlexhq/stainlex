import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule, type ISdkModel } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildFixtureModel } from '../../test/fixture-model.js';
import { createGoModule } from '../go.module.js';

const repositoryRoot = fileURLToPath(new URL('../../../../../', import.meta.url));
const fixturesDirectory = join(repositoryRoot, 'packages/conformance/fixtures');
const context = { generatorVersion: '0.0.0-test' };

/**
 * Every shape the Go writer refuses of the shared `pagination` conformance fixture on v2, in model
 * order. Only `accounts.list` (`cursor_page`) and `payouts.list` (`offset_page`, task 1336) are
 * written; each other scheme is refused by name.
 */
const v2Refusals = [
  'method cards.list: pagination scheme cursor_id_page: a page of kind cursor_id is not written',
  'method cards.list: pagination scheme cursor_id_page: field id is nested, per item, from a header or a top-level array',
  'method cards.list: pagination scheme cursor_id_page: field id of purpose cursor_item_id and type string',
  'method transfers.list: pagination scheme link_page: a page of kind cursor_url is not written',
  'method transfers.list: pagination scheme link_page: field next is nested, per item, from a header or a top-level array',
  'method transfers.list: pagination scheme link_page: field next of purpose cursor_url_field and type string',
  'method invoices.list: pagination scheme numbered_page: a page of kind page_number is not written',
  'method invoices.list: pagination scheme numbered_page: field total_pages of purpose total_page_count_field and type integer',
  'method events.list: pagination scheme single_page: a page of kind fake_page is not written',
  'method events.list: pagination scheme single_page: field items is nested, per item, from a header or a top-level array',
  'method charges.search: pagination scheme search_page: next-page parameters sent in the body',
  'method charges.search: pagination on a verb other than GET',
  'method refunds.list: pagination scheme continuing_page: continue_on_empty_items',
];

/**
 * The single-scheme pagination fixtures (task 1381) whose page each surface writes whole, by
 * `<fixture>@<surface>`, each with its page file snapshotted (M18 tasks 1389 to 1398).
 */
const writtenPageCells: readonly string[] = [
  'pagination-cursor-page@v1',
  'pagination-cursor-page@v2',
];

describe('the shared pagination fixture with a Go target (M5 task 452)', () => {
  const { yamlSourceService } = createSourcePositionsModule();
  const { modelNamingService } = createSdkModelModule(
    createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null)),
    createConfigModule(yamlSourceService),
  );
  const { goWriter } = createGoModule(modelNamingService);
  let root: string;

  /**
   * Copies a fixture, `pagination` by default, swaps its TypeScript target for a Go one, and drops
   * the config lines `droppedLines` matches.
   */
  async function buildModel(
    options: string,
    fixture = 'pagination',
    droppedLines = /^$/,
  ): Promise<ISdkModel> {
    const directory = mkdtempSync(join(root, 'fixture-'));
    cpSync(join(fixturesDirectory, fixture), directory, { recursive: true });
    const config = readFileSync(join(directory, 'stainless.yml'), 'utf8')
      .split('\n')
      .filter((line) => line === '' || !droppedLines.test(line))
      .join('\n')
      .replace(
        /targets:[\s\S]*$/,
        `targets:\n  go: { package_name: pagfixture, options: { go_module_path_override: example.invalid/pagination-go${options} } }\n`,
      );
    writeFileSync(join(directory, 'stainless.yml'), config);
    return buildFixtureModel(directory, ['go']);
  }

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-go-pagination-fixture-'));
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('refuses every scheme but cursor_page and offset_page by name on v2', async () => {
    const model = await buildModel(', enable_v2: true');

    expect(goWriter.inspect(model).shapes.map(({ description }) => description)).toEqual(
      v2Refusals,
    );
  });

  it('writes the page file of the two written schemes as snapshotted', async () => {
    const model = await buildModel(', enable_v2: true');
    const files = await goWriter.write(model, context);

    expect(
      files.find(({ path }) => path === 'packages/pagination/pagination.go')?.content,
    ).toMatchSnapshot('pagination.go');
    expect(files.find(({ path }) => path === 'account.go')?.content).toMatchSnapshot('account.go');
  });

  it('refuses every paged method but the cursor and offset ones on v1 as an evidence gap owned by phase 3 (tasks 464, 1390)', async () => {
    const model = await buildModel('');
    const paged = goWriter
      .inspect(model)
      .shapes.filter(({ description }) => description.includes('pagination'));

    expect(paged).toHaveLength(6);
    expect(paged.some(({ description }) => description.includes('payouts.list'))).toBe(false);
    expect(paged.some(({ description }) => description.includes('accounts.list'))).toBe(false);
    expect(paged.every(({ owner }) => owner === 'phase 3, re-check on new evidence')).toBe(true);
    expect(paged.map(({ description }) => description)).toContain(
      "method cards.list: pagination scheme cursor_id_page on v1, a cursor_id page in a form no pinned v1 Go SDK shows whole (v1 writes L's forward cursor_id page (L:pagination.go:14-121@008aeaf), K's next-cursor pages (K:pagination.go:13-133, 255-354@4b86a0d) and an offset page with a total)",
    );
    expect(
      (await goWriter.write(model, context)).find(
        ({ path }) => path === 'packages/pagination/pagination.go',
      )?.content,
    ).toContain('type OffsetPage[T any] struct {');
  });

  it.each(writtenPageCells)('writes %s whole, its page file as snapshotted', async (cell) => {
    const [fixture, surface] = cell.split('@');
    const model = await buildModel(surface === 'v2' ? ', enable_v2: true' : '', fixture);
    const files = await goWriter.write(model, context);

    expect(goWriter.inspect(model).shapes).toEqual([]);
    expect(
      files.find(({ path }) => path === 'packages/pagination/pagination.go')?.content,
    ).toMatchSnapshot();
  });

  it("writes GG's cursor page with no has_next_page on v2 (GG:pagination.go:24-77@b5bb6af9, task 1390)", async () => {
    const model = await buildModel(', enable_v2: true', 'pagination-cursor-page', /has_more:/);
    const files = await goWriter.write(model, context);

    expect(goWriter.inspect(model).shapes).toEqual([]);
    expect(
      files.find(({ path }) => path === 'packages/pagination/pagination.go')?.content,
    ).toMatchSnapshot();
  });

  it("writes L's forward cursor_id page on v1 and refuses nothing (task 464-P)", async () => {
    const model = await buildModel('', 'pagination-single');
    const files = await goWriter.write(model, context);

    expect(goWriter.inspect(model).shapes).toEqual([]);
    expect(
      files.find(({ path }) => path === 'packages/pagination/pagination.go')?.content,
    ).toContain('field := value.FieldByName("ID")');
  });
});
