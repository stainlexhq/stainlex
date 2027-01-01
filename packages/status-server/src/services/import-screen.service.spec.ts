import { afterEach, describe, expect, it, vi } from 'vitest';

import { MemberRole } from '../enums/member-role.enum.js';
import {
  createOtherPage,
  importForms,
  ImportScreens,
  statuspageStartPath,
} from '../test-support/import-screens.spec-support.js';
import { createPeople } from '../test-support/import-world.spec-support.js';
import { readWords } from '../test-support/sent-page.spec-support.js';
import {
  type IStandInAccount,
  readRecordedAccount,
  standInKey,
} from '../test-support/statuspage-stand-in.spec-support.js';
import type * as pauseFile from './pause.function.js';

const hourMs = 3_600_000;

/** Without planned downtime, which has the same table. */
const incidentTable = "incident WHERE kind <> 'maintenance'";

// Statuspage is asked once a second, and a minute after too many requests. Here nobody waits for that.
vi.mock('./pause.function.js', async (importOriginal) => {
  const { pause } = await importOriginal<typeof pauseFile>();
  const shorten = (durationMs: number): number => (durationMs < hourMs ? 0 : durationMs);
  return {
    pause: (durationMs: number, signal: AbortSignal): Promise<void> =>
      pause(shorten(durationMs), signal),
  };
});

/** What no file and no address may be called. */
const unusableIds = ['K3J9X2M1Q8ZP', 'tooshort', 'a'.repeat(60), '../../index.html'];

let screens: ImportScreens;

afterEach(() => screens.close());

/** Counts the rows of a table. */
async function count(table: string): Promise<number> {
  const [row] = await screens.query<{ count: number }>(`SELECT COUNT(*) AS count FROM ${table}`);
  return row?.count ?? 0;
}

/** @returns everything the database holds, as one text. */
async function readDatabase(): Promise<string> {
  const tables = await screens.query<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type = 'table'",
  );
  const rows = await Promise.all(
    tables.map(({ name }) => screens.query(`SELECT * FROM "${name}"`)),
  );
  return JSON.stringify(rows);
}

/** @returns the recorded account with something changed. */
function changeAccount(fields: Partial<IStandInAccount>): IStandInAccount {
  return { ...readRecordedAccount(), ...fields };
}

describe('ImportScreenService (F50, task 1808)', () => {
  it('goes on when the window is closed', async () => {
    screens = await ImportScreens.start();
    let hasRestarted = false;
    const { promise: isReading, resolve } = Promise.withResolvers<undefined>();
    screens.onRequest = (path): void => {
      if (path.includes('/uptime') && !hasRestarted) resolve(undefined);
    };
    await screens.post(importForms.read, { apiKey: standInKey }, statuspageStartPath);
    await isReading;
    // The browser is gone, and nobody asks for the screen. Whoever comes back sees how far it is.
    const underWay = await screens.readHtml();
    expect(underWay).toContain('data-live');
    expect(readWords(underWay)).toContain('You can close this window.');
    expect(readWords(underWay)).toContain('Components');

    // Even a server that stops loses nothing: the key goes with it, and the reading goes on from there.
    await screens.stopServer();
    const { length: askedBefore } = screens.statuspage.paths;
    hasRestarted = true;
    await screens.startServer();
    expect(await screens.readText()).toContain('goes on from there');
    await screens.readAccount();
    expect(await screens.readText()).toContain('What comes over');
    const askedAgain = screens.statuspage.paths.slice(askedBefore);
    expect(askedAgain.filter((path) => path.includes('/components?'))).toEqual([]);
  }, 120_000);

  it('asks for a fresh sign-in', async () => {
    screens = await ImportScreens.start();
    const html = await screens.readHtml(statuspageStartPath);
    screens.access.clock.advance(2 * hourMs);

    const late = await screens.readHtml(statuspageStartPath);
    expect(readWords(late)).toContain('You signed in more than an hour ago. Sign in again');
    expect(late).not.toContain('name="apiKey"');

    // The form was open before that. What it brings is not kept, since a page of ours would then have the key in it.
    const refused = await screens.postSaved(html, importForms.read, { apiKey: standInKey });
    expect(refused.status).toBe(401);
    const answer = await refused.text();
    expect(readWords(answer)).toContain('Sign in');
    expect(answer).not.toContain(standInKey);
    expect(screens.statuspage.paths).toEqual([]);
  });

  it('imports a recorded account end to end', async () => {
    screens = await ImportScreens.start();
    expect(await screens.readText('/set-up')).toContain('Import it from Statuspage');
    const start = await screens.readText(statuspageStartPath);
    expect(start).toContain('API key');

    await screens.readAccount();
    const preview = await screens.readText();
    expect(preview).toContain('Import Larkmoor from Statuspage');
    expect(preview).toContain('7 components');
    expect(await count('page')).toBe(0);

    const answer = await screens.apply();
    expect([answer.status, answer.headers.get('Location')]).toEqual([303, '/import']);
    const done = await screens.readText();
    expect(done).toContain('Imported.');
    expect(done).toContain('What came over');
    expect(done).toContain('7 components');
    expect(done).toContain('What to do next');
    expect(await screens.query('SELECT name FROM page')).toEqual([{ name: 'Larkmoor' }]);
    expect(await count('component')).toBe(7);
    expect(await count('incident')).toBeGreaterThan(0);
    // Nobody is told, and nothing that was read is left but the report.
    expect([await count('notice'), await count('delivery')]).toEqual([0, 0]);
    expect(await screens.query('SELECT kind FROM importItem')).toEqual([{ kind: 'result' }]);
    expect(screens.log).toEqual([]);
  }, 60_000);

  it('offers the other pages of the account as a list', async () => {
    const otherPages = [
      createOtherPage('Larkmoor EU'),
      createOtherPage('Larkmoor US', { domain: 'status.us.example.com' }),
      createOtherPage('Staff only', { viewers_must_be_team_members: true }),
    ];
    screens = await ImportScreens.start(changeAccount({ otherPages }));
    await screens.readAccount();
    const choice = await screens.readText();
    expect(choice).toContain('Which page?');
    expect(choice).toContain('Larkmoor EU');
    await screens.post(importForms.choose, { page: readRecordedAccount().page.id });
    await screens.finishWork();
    await screens.apply();

    const done = await screens.readText();
    expect(done).toContain('Other pages of your account');
    expect(done).not.toContain('Staff only');
    const found = await screens.post('name="addresses"', {});
    expect(found.status).toBe(200);
    const text = readWords(await found.text());
    expect(text).toContain('larkmooreu.statuspage.io');
    expect(text).toContain('status.us.example.com');
  }, 60_000);

  it('keeps the key nowhere: not in the database, the log, an address or a screen', async () => {
    screens = await ImportScreens.start(changeAccount({ otherPages: [createOtherPage('Two')] }));
    const answers = [await (await screens.readAccount()).text(), await screens.readHtml()];
    expect(await readDatabase()).not.toContain(standInKey);
    await screens.post(importForms.choose, { page: readRecordedAccount().page.id });
    await screens.finishWork();
    answers.push(await screens.readHtml());
    await screens.apply();
    answers.push(await screens.readHtml());

    expect(await readDatabase()).not.toContain(standInKey);
    expect(answers.join('')).not.toContain(standInKey);
    expect(screens.statuspage.urls.join(' ')).not.toContain(standInKey);
    expect(screens.log.join(' ')).not.toContain(standInKey);
    // The page asks a browser not to keep it either.
    const form = await screens.readHtml('/import?again=yes');
    expect(form).toMatch(/<input[^>]*type="password"[^>]*name="apiKey"/);
  }, 60_000);

  it.each([
    ['a wrong key', { status: 401, body: {} }, 'Statuspage refused the API key.'],
    ['too many requests', { status: 429, body: {} }, 'too many requests'],
    ['no answer', { status: 503, body: '' }, 'Statuspage does not answer.'],
  ])('says what happened and what to do: %s', async (_name, refusal, sentence) => {
    screens = await ImportScreens.start();
    screens.statuspage.answerFirst = (): typeof refusal => refusal;
    await screens.readAccount('wrongKey');

    const text = await screens.readText();
    expect(text).toContain('Nothing was imported.');
    expect(text).toContain(sentence);
    expect(text).toContain('API key');
    expect(text).not.toContain('wrongKey');
  });

  it('refuses a page for some readers before it reads or writes it', async () => {
    const { page } = readRecordedAccount();
    screens = await ImportScreens.start(
      changeAccount({ page: { ...page, viewers_must_be_team_members: true } }),
    );
    await screens.readAccount();

    expect(await screens.readText()).toContain('This page is private at Statuspage');
    expect(screens.statuspage.paths.every((path) => path.startsWith('/pages?'))).toBe(true);
    expect(await count('page')).toBe(0);
  });

  it.each(unusableIds)(
    'stops before it writes anything when the page has the id %s',
    async (id) => {
      const { page } = readRecordedAccount();
      screens = await ImportScreens.start(changeAccount({ page: { ...page, id } }));
      await screens.readAccount();

      const text = await screens.readText();
      expect(text).toContain('The id of this page at Statuspage cannot be used here.');
      expect(text).toContain('bring its subscribers over as a CSV file');
      expect(text).not.toContain(id);
      expect(screens.statuspage.paths.every((path) => path.startsWith('/pages?'))).toBe(true);
      expect(await count('page')).toBe(0);
      expect(await count('importItem')).toBe(0);
    },
  );

  it('imports nothing before the one question is answered', async () => {
    const active = createPeople(3, { created_at: '2023-05-01T10:00:00Z' });
    screens = await ImportScreens.start(changeAccount({ active }));
    await screens.readAccount();

    const refused = await screens.post(importForms.apply);
    expect(refused.status).toBe(422);
    expect(readWords(await refused.text())).toContain('Choose one of the two.');
    expect(await count('page')).toBe(0);
    await screens.apply({ oldSubscribers: 'ask' });
    expect(
      await screens.query("SELECT state FROM subscriber WHERE channel = 'email'"),
    ).toContainEqual({ state: 'unconfirmed' });
  }, 60_000);

  it('imports only what the open preview showed, when another page was read in another window', async () => {
    const active = createPeople(3, { created_at: '2023-05-01T10:00:00Z' });
    const account = changeAccount({ active });
    screens = await ImportScreens.start(account);
    await screens.readAccount();
    const opened = await screens.readHtml();
    account.page = { ...account.page, id: 'page00000002', name: 'Harbour' };
    await screens.readAccount(standInKey, '/import?again=yes');

    const answer = await screens.postSaved(opened, importForms.apply, { oldSubscribers: 'keep' });
    await screens.finishWork();

    expect(answer.status).toBe(422);
    const html = await answer.text();
    expect(readWords(html)).toContain('Another reading has taken the place of the one you saw.');
    expect(readWords(html)).toContain('Import Harbour from Statuspage');
    // The answer was about the people of the other page.
    expect(html).not.toMatch(/name="oldSubscribers"[^>]* checked/u);
    expect(await count('page')).toBe(0);

    await screens.postSaved(html, importForms.apply, { oldSubscribers: 'keep' });
    await screens.finishWork();
    expect(await screens.query('SELECT name FROM page')).toEqual([{ name: 'Harbour' }]);
  }, 60_000);

  it('shows what somebody has to look at after a second import', async () => {
    screens = await ImportScreens.start();
    await screens.readAccount();
    await screens.apply();
    const { database } = screens.access.server;
    const [component] = await screens.query<{ id: string; name: string }>(
      'SELECT id, name FROM component ORDER BY position LIMIT 1',
    );
    await database.writeBatch([
      { sql: "UPDATE component SET name = 'Ours' WHERE id = ?1", values: [component?.id ?? ''] },
    ]);

    await screens.readAccount(standInKey, '/import?again=yes');
    await screens.apply();

    const done = await screens.readText();
    expect(done).toContain('What to look at');
    expect(done).toContain('Somebody changed it here');
    expect(await screens.query("SELECT 1 FROM component WHERE name = 'Ours'")).toHaveLength(1);
  }, 60_000);

  it('goes on by itself when the server was stopped while it wrote', async () => {
    screens = await ImportScreens.start();
    await screens.readAccount();
    // The components are here and the incidents are not: the page would be green during an outage.
    const { leases } = screens.access.server.store;
    const renewal = vi.spyOn(leases, 'renew');
    renewal.mockImplementation((lease) => {
      if (renewal.mock.calls.length === 4) void screens.stopServer();
      renewal.mockName('counted');
      return Promise.resolve(lease.holder !== '');
    });
    await screens.apply();
    renewal.mockRestore();
    expect([await count('component'), await count(incidentTable)]).toEqual([7, 0]);
    const [note] = await screens.query("SELECT state FROM importItem WHERE kind = 'writing'");
    expect(note).toEqual({ state: 'waiting' });

    await screens.startServer();
    await screens.finishWork();

    expect(await screens.readText()).toContain('Imported.');
    expect(await count(incidentTable)).toBeGreaterThan(0);
  }, 60_000);

  it('opens for nobody but an owner', async () => {
    screens = await ImportScreens.start();
    await screens.signIn(MemberRole.editor);
    expect((await screens.open()).status).toBe(403);
  });
});
