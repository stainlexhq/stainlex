import type { IMonitorHttpExchange, IMonitorHttpRequest } from '@stainlex/monitor';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { statuspageApi } from '../constants/statuspage-api.constant.js';
import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import { ImportSource } from '../enums/import-source.enum.js';
import type { ISourceApi } from '../interfaces/i-source-api.js';
import type { IImportSourceReader } from '../ports/import-source-reader.port.js';
import { describeImportReport, describeImportResult } from './describe-import.function.js';
import { ImportReaderService } from './import-reader.service.js';
import { ImportStandingService } from './import-standing.service.js';
import {
  importForms,
  ImportScreens,
  statuspageStartPath,
} from '../test-support/import-screens.spec-support.js';
import { createPeople, ImportWorld } from '../test-support/import-world.spec-support.js';
import {
  type IStandInAccount,
  readRecordedAccount,
} from '../test-support/statuspage-stand-in.spec-support.js';

let closing: Array<() => Promise<void>> = [];

afterEach(async () => {
  await Promise.all(closing.map((close) => close()));
  closing = [];
});

/** @returns the recorded account with people about whom the one question is. */
function readAccountWithQuestion(): IStandInAccount {
  const account = readRecordedAccount();
  const old = createPeople(2, { created_at: '2023-05-01T10:00:00Z' });
  return { ...account, active: [...account.active, ...old] };
}

/** Opens the recorded account, and closes it after the test. */
async function openWorld(account?: IStandInAccount): Promise<ImportWorld> {
  const world = await ImportWorld.open(account);
  closing.push(() => world.close());
  return world;
}

/** @returns which service the newest import is from, by the database. */
async function findSource({ access }: ImportWorld): Promise<ImportSource> {
  const { source } = await new ImportStandingService(
    access.server.store.reader,
    access.clock,
  ).find();
  return source;
}

/** @returns the rows of a kind as the database has them. */
function readDocuments({ access }: ImportWorld, kind: ImportItemKind): Promise<object[]> {
  return access.server.store.reader.readAll<object>({
    sql: 'SELECT documentJson FROM importItem WHERE kind = ?1',
    values: [kind],
  });
}

/** @returns a reader that asks its service for one thing. */
function createSimpleReader(api: ISourceApi): IImportSourceReader {
  return {
    api,
    listPages: () => Promise.resolve([]),
    readAccount: async ({ client }): Promise<void> => void (await client.read('/something')),
  };
}

/** @returns a screen without what each session and each file has of its own. */
function maskScreen(html: string): string {
  return html
    .replaceAll(/(name="formToken" value=")[^"]*/g, '$1…')
    .replaceAll(/(nonce=")[^"]*/g, '$1…');
}

describe('an import knows its service (F50, task 1906)', () => {
  it('says word for word what it said before', async () => {
    const world = await openWorld(readAccountWithQuestion());
    const { importId } = await world.read();
    const report = await world.previews.createReport(importId);
    if (report === null) throw new Error('There is no report.');
    expect({ ...report, importId: '' }).toMatchSnapshot('report');
    expect(describeImportReport(report)).toMatchSnapshot('report as text');

    const screens = await ImportScreens.start(readAccountWithQuestion());
    closing.push(() => screens.close());
    expect(maskScreen(await screens.readHtml(statuspageStartPath))).toMatchSnapshot('start');
    expect(maskScreen(await screens.readHtml('/set-up'))).toMatchSnapshot('set-up');
    await screens.readAccount('wrongKey');
    expect(await screens.readText()).toMatchSnapshot('refused key');
    await screens.readAccount();
    expect(screens.statuspage.urls).toMatchSnapshot('addresses');
    expect(maskScreen(await screens.readHtml())).toMatchSnapshot('preview');
    await screens.post(importForms.apply, { oldSubscribers: 'keep' });
    await screens.finishWork();
    expect(maskScreen(await screens.readHtml())).toMatchSnapshot('result');
    const { result } = await screens.readStanding();
    if (result === null) throw new Error('There is no result.');
    expect(result).toMatchSnapshot('result row');
    expect(describeImportResult(result)).toMatchSnapshot('result as text');
  });

  it('takes an import without a service for one from Statuspage', async () => {
    const world = await openWorld();
    const { importId } = await world.read();
    expect(await readDocuments(world, ImportItemKind.import)).toEqual([
      { documentJson: '{"pageId":"page00000001"}' },
    ]);
    expect(await findSource(world)).toBe(ImportSource.statuspage);
    expect(await world.previews.createReport(importId)).not.toHaveProperty('source');

    world.access.clock.advance(1);
    await world.staging.open('anotherPage', ImportSource.instatus);
    expect(await findSource(world)).toBe(ImportSource.instatus);
  });

  it('goes on with an import that 0.6 began', async () => {
    const world = await openWorld();
    const stop = new AbortController();
    world.onRequest = (path): void => {
      if (path.includes('/incidents?')) stop.abort();
    };
    const begun = await world.read(stop.signal);
    expect(begun.isComplete).toBe(false);
    // The rows of 0.6 name no service, and neither do these.
    expect(JSON.stringify(await world.readRows())).not.toContain('"source');
    const { paths } = world.statuspage;
    const { length: askedFirst } = paths;

    expect(await world.read()).toEqual({ ...begun, isComplete: true });
    expect(paths.slice(askedFirst).filter((path) => path.includes('/components?'))).toEqual([]);

    // Now it is stopped while it is written: after its first note.
    const { staging, writer } = world.importer;
    const halt = new AbortController();
    const save = vi.spyOn(staging, 'save').mockImplementation(async (...args) => {
      save.mockRestore();
      await staging.save(...args);
      halt.abort();
    });
    expect(await writer.write(begun.importId, null, halt.signal)).toBeNull();
    const [note] = await readDocuments(world, ImportItemKind.writing);
    expect(note).toBeDefined();
    expect(JSON.stringify(note)).not.toContain('source');

    const result = await writer.write(begun.importId, null, new AbortController().signal);
    expect(result).toMatchObject({ pageName: 'Larkmoor', isFirst: true });
    expect(result).not.toHaveProperty('source');
    expect(await findSource(world)).toBe(ImportSource.statuspage);
  });

  it('sends a key to the host of its own service only', async () => {
    const { access, pause, staging } = await openWorld();
    const sent: IMonitorHttpRequest[] = [];
    const otherApi: ISourceApi = {
      ...statuspageApi,
      ...{ source: ImportSource.instatus, baseUrl: 'https://other.example.com' },
      toAuthorization: (apiKey) => `Bearer ${apiKey}`,
    };
    const readers = [statuspageApi, otherApi].map(createSimpleReader);
    const pageReader = new ImportReaderService(access.server.store.leases, staging, readers, {
      ...{ clock: access.clock, pause },
      httpRequester: {
        send: (request): Promise<IMonitorHttpExchange> => {
          sent.push(request);
          const body = new TextEncoder().encode('{}');
          return Promise.resolve({ status: 200, headers: {}, body, timeMs: 0, failure: null });
        },
      },
    });
    const { signal } = new AbortController();
    const { instatus, statuspage } = ImportSource;
    await pageReader.read({ source: instatus, pageId: 'one', apiKey: 'keyOfTheOther', signal });
    await pageReader.read({ source: statuspage, pageId: 'two', apiKey: 'keyOfStatuspage', signal });

    expect(sent.map(({ headers, url }) => [url, headers.authorization])).toEqual([
      ['https://other.example.com/something', 'Bearer keyOfTheOther'],
      ['https://api.statuspage.io/v1/something', 'OAuth keyOfStatuspage'],
    ]);
  });

  it('keeps the time zone and the search setting of the page when a service gives none', async () => {
    const world = await openWorld();
    const { importId } = await world.read();
    const [page] = await world.listAll(importId, ImportItemKind.page);
    if (page === undefined) throw new Error('There is no page.');
    /** Brings the page over with these two. @returns what the page here has then. */
    const bring = async (
      time_zone: string | null,
      hidden_from_search: boolean | null,
    ): Promise<object[]> => {
      const document = { ...page.document, time_zone, hidden_from_search };
      await world.staging.save(importId, [{ ...page, document }]);
      expect(await world.previews.createReport(importId)).not.toBeNull();
      await world.importer.pages.write(importId);
      return world.access.server.store.reader.readAll<object>({
        sql: "SELECT timeZone, settingsJson ->> 'isHiddenFromSearch' AS isHiddenFromSearch FROM page",
        values: [],
      });
    };

    const kept = [{ timeZone: 'Europe/London', isHiddenFromSearch: 1 }];
    expect(await bring('Europe/London', true)).toEqual(kept);
    expect(await bring(null, null)).toEqual(kept);
    expect(await bring('UTC', false)).toEqual([{ timeZone: 'UTC', isHiddenFromSearch: 0 }]);
  });
});
