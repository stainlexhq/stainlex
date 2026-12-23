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
 * order. `accounts.list` (`cursor_page`), `cards.list` (`cursor_id_page`, task 1391),
 * `invoices.list` (`numbered_page`, task 1393), `events.list` (`single_page`, tasks 1394, 1396) and
 * `payouts.list` (`offset_page`, task 1336) are written; each other scheme is refused by name.
 */
const v2Refusals = [
  'method transfers.list: pagination scheme link_page: field next read from a header or a top-level array Go does not write',
  'method charges.search: pagination scheme search_page: next-page parameters sent in the body',
  'method charges.search: pagination on a verb other than GET',
  'method refunds.list: pagination scheme continuing_page: continue_on_empty_items',
];

/**
 * The single-scheme pagination fixtures (task 1381) whose page each surface writes whole, by
 * `<fixture>@<surface>`, each with its page file snapshotted (M18 tasks 1389 to 1398).
 */
const writtenPageCells: readonly string[] = [
  'pagination-cursor-header@v1',
  'pagination-cursor-header@v2',
  'pagination-cursor-id@v1',
  'pagination-cursor-id@v2',
  'pagination-cursor-page@v1',
  'pagination-cursor-page@v2',
  'pagination-cursor-url@v1',
  'pagination-cursor-url@v2',
  'pagination-fake-page@v1',
  'pagination-fake-page-array@v1',
  'pagination-fake-page-array@v2',
  'pagination-fake-page@v2',
  'pagination-offset-no-total@v1',
  'pagination-offset-no-total@v2',
  'pagination-page-number-no-fields@v1',
  'pagination-page-number-no-fields@v2',
  'pagination-page-number@v1',
  'pagination-page-number@v2',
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

  it('refuses every scheme v2 does not write by name', async () => {
    const model = await buildModel(', enable_v2: true');

    expect(goWriter.inspect(model).shapes.map(({ description }) => description)).toEqual(
      v2Refusals,
    );
  });

  it('writes the page file of the written schemes as snapshotted', async () => {
    const model = await buildModel(', enable_v2: true');
    const files = await goWriter.write(model, context);

    expect(
      files.find(({ path }) => path === 'packages/pagination/pagination.go')?.content,
    ).toMatchSnapshot('pagination.go');
    expect(files.find(({ path }) => path === 'account.go')?.content).toMatchSnapshot('account.go');
  });

  it('refuses every paged method v1 does not write as an evidence gap owned by phase 3 (task 464; lifted by tasks 1390 to 1398)', async () => {
    const model = await buildModel('');
    const paged = goWriter
      .inspect(model)
      .shapes.filter(({ description }) => description.includes('pagination'));

    expect(paged).toHaveLength(3);
    expect(paged.some(({ description }) => description.includes('payouts.list'))).toBe(false);
    expect(paged.some(({ description }) => description.includes('accounts.list'))).toBe(false);
    expect(paged.some(({ description }) => description.includes('cards.list'))).toBe(false);
    expect(paged.some(({ description }) => description.includes('invoices.list'))).toBe(false);
    expect(paged.some(({ description }) => description.includes('events.list'))).toBe(false);
    expect(paged.every(({ owner }) => owner === 'phase 3, re-check on new evidence')).toBe(true);
    expect(paged.map(({ description }) => description)).toContain(
      "method transfers.list: pagination scheme link_page on v1, a cursor_url page in a form no pinned v1 Go SDK shows whole (v1 writes L's forward cursor_id page (L:pagination.go:14-121@008aeaf), K's next-cursor pages (K:pagination.go:13-133, 255-354@4b86a0d) and an offset page with a total)",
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
