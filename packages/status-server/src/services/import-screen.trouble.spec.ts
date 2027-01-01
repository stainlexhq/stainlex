import { LeaseName } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { importRules } from '../constants/import-rules.constant.js';
import {
  createOtherPage,
  importForms,
  ImportScreens,
  statuspageStartPath,
} from '../test-support/import-screens.spec-support.js';
import { readWords } from '../test-support/sent-page.spec-support.js';
import {
  type IStandInAccount,
  readRecordedAccount,
  standInKey,
} from '../test-support/statuspage-stand-in.spec-support.js';
import { isPublishingHeld } from './import-hold.function.js';
import type * as pauseFile from './pause.function.js';

const minuteMs = 60_000;

/** Without planned downtime, which has the same table. */
const incidentTable = "incident WHERE kind <> 'maintenance'";

// Nobody waits for Statuspage here. Whatever looks again and again does so a few times a second.
vi.mock('./pause.function.js', async (importOriginal) => {
  const { pause } = await importOriginal<typeof pauseFile>();
  const looks: readonly number[] = [importRules.leaseRetryMs, importRules.choiceLookMs];
  return {
    pause: (durationMs: number, signal: AbortSignal): Promise<void> =>
      pause(looks.includes(durationMs) ? 20 : 0, signal),
  };
});

let screens: ImportScreens;

beforeEach(async () => {
  screens = await ImportScreens.start();
});

afterEach(() => screens.close());

/** Starts again with another account. */
async function openWith(fields: Partial<IStandInAccount>): Promise<void> {
  await screens.close();
  screens = await ImportScreens.start({ ...readRecordedAccount(), ...fields });
}

/** Counts the rows of a table. */
async function count(table: string): Promise<number> {
  const [row] = await screens.query<{ count: number }>(`SELECT COUNT(*) AS count FROM ${table}`);
  return row?.count ?? 0;
}

/** Runs a statement on the database, as somebody else would. */
async function run(sql: string, values: ReadonlyArray<string | number> = []): Promise<void> {
  await screens.access.server.database.writeBatch([{ sql, values }]);
}

/** Lets every write of an incident fail, until {@link mendWriting}. */
function breakWriting(): Promise<void> {
  return run(`CREATE TRIGGER broken BEFORE INSERT ON incident WHEN NEW.kind <> 'maintenance'
    BEGIN SELECT RAISE(ABORT, 'broken'); END`);
}

function mendWriting(): Promise<void> {
  return run('DROP TRIGGER broken');
}

/** @returns whether the page would wait with publishing now. */
function isHeld(): Promise<boolean> {
  const { clock, server } = screens.access;
  return isPublishingHeld(server.store.reader, clock.now().getTime());
}

/** Reads the account of several pages, up to the question which it is. */
async function reachChoice(): Promise<void> {
  await openWith({ otherPages: [createOtherPage('Second')] });
  await screens.readAccount();
  expect(await screens.readText()).toContain('Which page?');
}

describe('the import in trouble (F50, task 1808)', () => {
  it('holds publishing from the first stop on, however often a server starts and fails again', async () => {
    await screens.readAccount();
    await breakWriting();
    await screens.apply();
    expect(await isHeld()).toBe(true);

    for (let start = 0; start < 2; start += 1) {
      screens.access.clock.advance(9 * minuteMs);
      await screens.stopServer();
      await screens.startServer();
      await screens.finishWork();
    }

    expect(await isHeld()).toBe(false);
  }, 60_000);

  it('lets an incident that the team publishes through at once', async () => {
    await screens.readAccount();
    await breakWriting();
    await screens.apply();
    await mendWriting();
    expect(await isHeld()).toBe(true);

    screens.access.clock.advance(1_000);
    await screens.reportIncident('Payments fail');

    expect(await isHeld()).toBe(false);
  }, 60_000);

  it('says on Home and on its screen that incidents are missing, with the way to go on', async () => {
    await screens.readAccount();
    await breakWriting();
    await screens.apply();
    const sentence =
      'The import from Statuspage stopped before all incidents were here, so your page may lack some.';

    expect(await screens.readText()).toContain(sentence);
    const home = await screens.readHtml('/');
    expect(readWords(home)).toContain(sentence);
    expect(home).toMatch(/<a[^>]*href="\/import"[^>]*>Go on</);

    await mendWriting();
    await screens.post(importForms.goOn);
    await screens.finishWork();
    expect(await screens.readText('/')).not.toContain(sentence);
    expect(await count(incidentTable)).toBe(10);
  }, 60_000);

  it('offers to read everything again when the writing always fails', async () => {
    await screens.readAccount();
    await breakWriting();
    await screens.apply();
    expect(await screens.readHtml()).toContain('href="/import?again=yes"');

    await mendWriting();
    const { length: askedBefore } = screens.statuspage.paths;
    await screens.readAccount(standInKey, '/import?again=yes');
    expect(screens.statuspage.paths.length).toBeGreaterThan(askedBefore + 10);
    expect(await screens.readText()).toContain('What comes over');
    await screens.apply();

    expect(await screens.readText()).toContain('Imported.');
    expect(await screens.query('SELECT kind FROM importItem')).toEqual([{ kind: 'result' }]);
  }, 60_000);

  it('still knows what a stopped import brought, and when it stopped, once everything is read afresh', async () => {
    await screens.readAccount();
    await breakWriting();
    await screens.apply();
    const readNotes = (): Promise<object[]> =>
      screens.query(`SELECT documentJson ->> 'beganAtMs' AS beganAtMs, documentJson ->> 'knownRows' AS knownRows,
          COALESCE(documentJson ->> 'stoppedAtMs', documentJson ->> 'signAtMs') AS stoppedAtMs
        FROM importItem WHERE kind = 'writing' ORDER BY readAt`);
    const [stopped] = await readNotes();

    screens.access.clock.advance(minuteMs);
    await screens.readAccount(standInKey, '/import?again=yes');
    await screens.apply();
    expect(await readNotes()).toEqual([stopped, stopped]);

    await mendWriting();
    await screens.post(importForms.goOn);
    await screens.finishWork();
    const text = await screens.readText();
    expect(text).toContain('7 components');
    expect(text).toContain('5 maintenances');
  }, 60_000);

  it('writes nothing more once its lease is lost', async () => {
    await screens.readAccount();
    const { leases } = screens.access.server.store;
    const renewal = vi.spyOn(leases, 'renew').mockImplementation(async () => {
      const [note] = await screens.query<{ step: string }>(
        "SELECT documentJson ->> 'step' AS step FROM importItem WHERE kind = 'writing'",
      );
      return note?.step !== 'incidents';
    });
    await screens.apply();
    renewal.mockRestore();

    expect(await count(incidentTable)).toBe(0);
    expect(await screens.readText()).toContain('Another import is running.');
  }, 60_000);

  it('leaves the import of a restored database alone', async () => {
    await screens.readAccount();
    await breakWriting();
    await screens.apply();
    await mendWriting();
    await run(
      `INSERT INTO publication (pageId, publisherId, publishedRevision, restoredAt) SELECT id, 'x', 0, 1 FROM page`,
    );

    await screens.stopServer();
    await screens.startServer();
    await screens.finishWork();

    expect(await count(incidentTable)).toBe(0);
  }, 60_000);

  it('does not take the end of a command for a failure when it starts beside one', async () => {
    await screens.readAccount();
    await breakWriting();
    await screens.apply();
    await mendWriting();
    await screens.stopServer();
    const { leases } = screens.access.server.store;
    const lease = await leases.take(LeaseName.import);

    // The command writes, and is done later.
    await screens.startServer();
    expect(await screens.readText()).toContain('You can close this window.');
    const [note] = await screens.query<{ importId: string }>(
      "SELECT importId FROM importItem WHERE kind = 'writing'",
    );
    const result = { pageName: 'Larkmoor', isFirst: true, added: [], refreshed: [] };
    await run('DELETE FROM importItem');
    await run(
      "INSERT INTO importItem (importId, kind, externalId, documentJson, state, readAt) VALUES (?1, 'result', 'p', ?2, 'read', ?3)",
      [
        note?.importId ?? '',
        JSON.stringify({ ...result, lines: [], problems: [], otherPages: [] }),
        screens.access.clock.now().getTime(),
      ],
    );
    if (lease !== null) await leases.giveUp(lease);
    await screens.finishWork();

    const text = await screens.readText();
    expect(text).toContain('Larkmoor is imported');
    expect(text).not.toContain('Nothing was imported.');
    expect(screens.log).toHaveLength(1);
  }, 60_000);

  it('drops the key when its owner signs out before the page is chosen', async () => {
    await reachChoice();
    const html = await screens.readHtml();
    await screens.signOut();
    await screens.finishWork();
    await screens.signIn();

    expect(await screens.readText()).toContain('You signed out, so the key was dropped.');
    const { length: askedBefore } = screens.statuspage.paths;
    const late = await screens.postAnew(html, importForms.choose, {
      page: readRecordedAccount().page.id,
    });
    expect(late.status).toBe(303);
    await screens.finishWork();
    expect(screens.statuspage.paths).toHaveLength(askedBefore);
  }, 60_000);

  it('drops the key when nobody chooses a page for ten minutes', async () => {
    await reachChoice();
    screens.access.clock.advance(9 * minuteMs);
    expect(await screens.readText()).toContain('Which page?');
    screens.access.clock.advance(2 * minuteMs);
    await screens.finishWork();

    expect(await screens.readText()).toContain('Nobody chose a page for ten minutes');
  }, 60_000);

  it('takes another key while it asks for the page', async () => {
    await reachChoice();
    expect(await screens.readText()).toContain('Use another key');
    await screens.post(importForms.otherKey);
    await screens.finishWork();

    const text = await screens.readText();
    expect(text).toContain('API key of Statuspage');
    expect(text).not.toContain('Nothing was imported.');
  }, 60_000);

  it('shows an account whose pages have addresses that are none', async () => {
    await openWith({
      otherPages: [
        createOtherPage('Broken', { domain: 'not a host/', subdomain: '' }),
        createOtherPage('Whole', { domain: 'https://status.whole.example.com/' }),
      ],
    });
    await screens.readAccount();

    const answer = await screens.open();
    expect(answer.status).toBe(200);
    const text = readWords(await answer.text());
    expect(text).toContain('Broken');
    expect(text).toContain('Whole, status.whole.example.com');
  }, 60_000);

  it('ends with the server while Statuspage takes a question and never answers', async () => {
    const { promise: arrived, resolve } = Promise.withResolvers<undefined>();
    screens.statuspage.isSilent = true;
    screens.onRequest = (): void => resolve(undefined);
    await screens.post(importForms.read, { apiKey: standInKey }, statuspageStartPath);
    await arrived;
    expect(await screens.readText()).toContain('Finding your page');

    await screens.stopServer();
    expect(screens.log).toEqual([]);
  }, 10_000);

  it('gives up on a network that hangs, and says so', async () => {
    screens.statuspage.isSilent = true;
    screens.statuspage.longestMs = 50;
    await screens.readAccount();

    expect(await screens.readText()).toContain('Statuspage does not answer.');
    expect(screens.statuspage.paths).toHaveLength(5);
  }, 15_000);
});
