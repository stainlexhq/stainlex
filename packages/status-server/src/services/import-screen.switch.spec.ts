import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createOtherPage,
  importForms,
  ImportScreens,
  instatusStartPath,
  statuspageStartPath,
} from '../test-support/import-screens.spec-support.js';
import { instatusPerson } from '../test-support/instatus-people-world.spec-support.js';
import {
  instatusStandInKey,
  readInstatusAccount,
} from '../test-support/instatus-stand-in.spec-support.js';
import { readWords } from '../test-support/sent-page.spec-support.js';
import {
  readRecordedAccount,
  standInKey,
} from '../test-support/statuspage-stand-in.spec-support.js';
import { isPublishingHeld } from './import-hold.function.js';
import type * as pauseFile from './pause.function.js';

// Nobody waits for a service here.
vi.mock('./pause.function.js', async (importOriginal) => {
  const { pause } = await importOriginal<typeof pauseFile>();
  return { pause: (_durationMs: number, signal: AbortSignal): Promise<void> => pause(0, signal) };
});

const otherInstatusPath = `${instatusStartPath}&again=yes`;
const otherStatuspagePath = `${statuspageStartPath}&again=yes`;

let screens: ImportScreens;

beforeEach(async () => {
  const people = [{ ...instatusPerson('ada') }];
  screens = await ImportScreens.startInstatus({ ...readInstatusAccount(), people });
});

afterEach(() => screens.close());

/** Changes the database by hand. */
async function run(sql: string): Promise<void> {
  await screens.access.server.database.writeBatch([{ sql, values: [] }]);
}

/** Writes the import that is read, and stops it before the first incident. */
async function stopWriting(values: Readonly<Record<string, string>> = {}): Promise<void> {
  await run(
    "CREATE TRIGGER broken BEFORE INSERT ON incident BEGIN SELECT RAISE(ABORT, 'broken'); END",
  );
  await screens.apply(values);
  await run('DROP TRIGGER broken');
}

/** Imports the account of Statuspage, which stops before the first incident. */
async function stopStatuspage(path = statuspageStartPath): Promise<void> {
  await screens.readAccount(standInKey, path);
  await stopWriting();
}

/** The same with that of Instatus. */
async function stopInstatus(): Promise<void> {
  await screens.readAccount(instatusStandInKey, otherInstatusPath);
  await stopWriting({ oldSubscribers: 'keep' });
}

/** Writes the import that is read, and stops it when it has ended the others. */
async function stopAfterIncidents(values: Readonly<Record<string, string>> = {}): Promise<void> {
  await run(
    "CREATE TRIGGER broken BEFORE INSERT ON template BEGIN SELECT RAISE(ABORT, 'broken'); END",
  );
  await screens.apply(values);
  expect((await screens.readStanding()).result).toBeNull();
  await run('DROP TRIGGER broken');
}

/** Makes Statuspage answer with another page, which has one component and one template. */
function showOtherPage(name: string, componentId: string): void {
  const { account } = screens.statuspage;
  const { components, templates } = readRecordedAccount();
  account.page = createOtherPage(name);
  Object.assign(account, {
    ...{ groups: [], incidents: [] },
    components: components
      .slice(0, 1)
      .map((one) => ({ ...one, id: componentId, name: `Desk of ${name}`, group_id: null })),
    templates: templates.slice(0, 1).map((one) => ({ ...one, id: `t${componentId.slice(1)}` })),
  });
}

/** @returns the headings about stopped imports on the screen of the one that is done, each with the service. */
async function listLeftoverTitles(): Promise<readonly string[]> {
  const { result } = await screens.readStanding();
  const names = (result?.problems ?? []).map(({ name }) => name);
  return names.filter((name) => name.startsWith('What the stopped import'));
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

describe('a team that goes from one service to the other midway (F50, task 1910)', () => {
  it('imports nothing of Statuspage by a preview that Instatus has taken the place of', async () => {
    await screens.readAccount(standInKey, statuspageStartPath);
    const opened = await screens.readHtml();
    await screens.readAccount(instatusStandInKey, otherInstatusPath);
    expect(await screens.readText()).toContain('Import Larkmoor from Instatus');

    const answer = await screens.postSaved(opened, importForms.apply);
    await screens.finishWork();

    expect(answer.status).toBe(422);
    expect(readWords(await answer.text())).toContain('Import Larkmoor from Instatus');
    expect(await screens.query('SELECT 1 FROM page')).toEqual([]);
  });

  it('forgets a stopped import of Statuspage once Instatus is imported', async () => {
    await stopStatuspage();
    const sentence = 'stopped before all incidents were here';
    expect(await screens.readText('/')).toContain(sentence);

    await screens.readAccount(instatusStandInKey, otherInstatusPath);
    // The page lacks them until then.
    expect(await screens.readText('/')).toContain(sentence);
    await screens.apply({ oldSubscribers: 'keep' });

    expect(await screens.readText()).toContain('Larkmoor is imported');
    expect(await screens.readText('/')).not.toContain(sentence);
    const { clock, server } = screens.access;
    expect(await isPublishingHeld(server.store.reader, clock.now().getTime())).toBe(false);
  });

  it('says what the stopped import of Statuspage has left here, and what to do', async () => {
    await stopStatuspage();
    await screens.readAccount(instatusStandInKey, otherInstatusPath);
    await screens.apply({ oldSubscribers: 'keep' });

    const done = await screens.readText();
    expect(done).toContain('What the stopped import of Larkmoor from Statuspage left here');
    const names = await screens.query<{ name: string }>(
      "SELECT name FROM component WHERE id NOT LIKE 'cm0%' ORDER BY name",
    );
    expect(names).toHaveLength(7);
    expect(done).toMatch(/left here 1 group \(Payments\) and 7 components \(/u);
    expect(names.some(({ name }) => done.includes(name))).toBe(true);
    expect(done).toContain('15 of its incidents and maintenances did not come over.');
    expect(done).toContain('delete them here');
    expect(done).toContain('import from Statuspage again');

    // It is told once: the next import finds nothing stopped.
    await screens.readAccount(instatusStandInKey, otherInstatusPath);
    await screens.apply();
    expect(await screens.readText()).not.toContain('What the stopped import');
  }, 60_000);

  it('says what Instatus has left when the stopped import of Statuspage goes on after it', async () => {
    await stopStatuspage();
    await stopInstatus();
    await screens.readAccount(standInKey, otherStatuspagePath);
    await screens.apply();

    expect(await listLeftoverTitles()).toEqual([
      'What the stopped import of Larkmoor from Instatus left here',
    ]);
    const { result } = await screens.readStanding();
    const names = await screens.query<{ name: string }>(
      "SELECT name FROM component WHERE id LIKE 'cm0%'",
    );
    expect(names.length).toBeGreaterThan(0);
    const text = result?.problems.map((problem) => problem.text).join(' ') ?? '';
    expect(text).toContain(`${String(names.length)} components (`);
  }, 60_000);

  it('says what Statuspage has left when the stopped import of Instatus goes on after it', async () => {
    await stopInstatus();
    await stopStatuspage(otherStatuspagePath);
    await screens.readAccount(instatusStandInKey, otherInstatusPath);
    await screens.apply({ oldSubscribers: 'keep' });

    expect(await listLeftoverTitles()).toEqual([
      'What the stopped import of Larkmoor from Statuspage left here',
    ]);
    expect(await screens.readText()).toMatch(/left here 1 group \(Payments\) and 7 components \(/u);
  }, 60_000);

  it('says once what two stopped imports of the same page have left', async () => {
    await stopStatuspage();
    await stopStatuspage(otherStatuspagePath);
    await screens.readAccount(instatusStandInKey, otherInstatusPath);
    await screens.apply({ oldSubscribers: 'keep' });

    expect(await listLeftoverTitles()).toEqual([
      'What the stopped import of Larkmoor from Statuspage left here',
    ]);
  }, 60_000);

  it('says of each of two pages what its stopped import has left', async () => {
    await stopStatuspage();
    await stopInstatus();
    const { account } = screens.statuspage;
    account.page = createOtherPage('Other Shop');
    Object.assign(account, { components: [], groups: [], incidents: [], templates: [] });
    await screens.readAccount(standInKey, otherStatuspagePath);
    await screens.apply();

    expect(await listLeftoverTitles()).toEqual([
      'What the stopped import of Larkmoor from Statuspage left here',
      'What the stopped import of Larkmoor from Instatus left here',
    ]);
    // Neither counts what the other has brought.
    const done = await screens.readText();
    expect(done).toMatch(/from Statuspage left here 1 group \(Payments\) and 7 components \(/u);
    expect(done).toMatch(/from Instatus left here 1 group \(Moorings\) and 7 components \(/u);
  }, 60_000);

  it('says what each has left of a chain of imports that ended one another and never finished', async () => {
    await stopStatuspage();
    await screens.readAccount(instatusStandInKey, otherInstatusPath);
    await stopAfterIncidents({ oldSubscribers: 'keep' });
    showOtherPage('Second Shop', 'second000001');
    await screens.readAccount(standInKey, otherStatuspagePath);
    await stopAfterIncidents();

    // Since then somebody has hidden one thing of the first and deleted one of the second; the last import has another of the first.
    const listFirst = (): Promise<Array<{ id: string; name: string }>> =>
      screens.query(
        "SELECT id, name FROM component WHERE id NOT LIKE 'cm0%' AND id <> 'second000001' ORDER BY id",
      );
    const [hidden, taken] = await listFirst();
    await run(`UPDATE component SET archivedAt = 1 WHERE id = '${hidden?.id ?? ''}'`);
    await run("DELETE FROM incident WHERE id = 'cm0checkoutslow0000000000'");
    const incidents = await screens.query('SELECT 1 FROM incident');
    showOtherPage('Third Shop', taken?.id ?? '');
    await screens.readAccount(standInKey, otherStatuspagePath);
    await screens.apply();

    expect(await listLeftoverTitles()).toEqual([
      'What the stopped import of Larkmoor from Statuspage left here',
      'What the stopped import of Larkmoor from Instatus left here',
      'What the stopped import of Second Shop from Statuspage left here',
    ]);
    const { result } = await screens.readStanding();
    const [first = '', second = '', third = ''] = (result?.problems ?? [])
      .filter(({ name }) => name.startsWith('What the stopped import'))
      .map(({ text }) => text);
    expect(first).toMatch(/^1 group \(Payments\) and 5 components \(/u);
    expect(first).toContain('15 of its incidents and maintenances did not come over.');
    for (const gone of [hidden, taken]) expect(first).not.toContain(gone?.name);
    expect(second).toMatch(/^1 group \(Moorings\), 7 components \(/u);
    expect(second).not.toContain('Checkout is slow');
    const counts = [...second.matchAll(/(\d+) (?:incident|maintenance)s? /gu)];
    expect(counts.reduce((sum, [, count]) => sum + Number(count), 0)).toBe(incidents.length);
    expect(third).toMatch(/^1 component \(Desk of Second Shop\)\./u);
  }, 60_000);

  it('says once what a page has left that was stopped, ended and stopped again', async () => {
    await stopStatuspage();
    await screens.readAccount(instatusStandInKey, otherInstatusPath);
    await stopAfterIncidents({ oldSubscribers: 'keep' });
    await screens.readAccount(standInKey, otherStatuspagePath);
    await stopAfterIncidents();
    showOtherPage('Third Shop', 'third0000001');
    await screens.readAccount(standInKey, otherStatuspagePath);
    await screens.apply();

    expect(await listLeftoverTitles()).toEqual([
      'What the stopped import of Larkmoor from Statuspage left here',
      'What the stopped import of Larkmoor from Instatus left here',
    ]);
    const { result } = await screens.readStanding();
    const texts = (result?.problems ?? []).map(({ text }) => text);
    expect(texts.find((text) => text.includes('(Payments)'))).toContain(' 7 components (');
  }, 60_000);

  it('counts what an import has left for its own page only, when the import that ended it began first', async () => {
    await stopInstatus();
    await stopStatuspage(otherStatuspagePath);
    await screens.readAccount(instatusStandInKey, otherInstatusPath);
    await stopAfterIncidents({ oldSubscribers: 'keep' });
    showOtherPage('Third Shop', 'third0000001');
    await screens.readAccount(standInKey, otherStatuspagePath);
    await screens.apply();

    const done = await screens.readText();
    expect(await listLeftoverTitles()).toHaveLength(2);
    expect(done).toMatch(/from Statuspage left here 1 group \(Payments\) and 7 components \(/u);
    expect(done).toMatch(/from Instatus left here 1 group \(Moorings\), 7 components \(/u);
  }, 60_000);

  it.each([
    ['before', "BEFORE DELETE ON importItem WHEN OLD.kind = 'writing'"],
    ['after', 'BEFORE INSERT ON template'],
  ])(
    'says once what was left when it is stopped right %s it has ended the others',
    async (_moment, event) => {
      await stopInstatus();
      await screens.readAccount(standInKey, otherStatuspagePath);
      await run(`CREATE TRIGGER broken ${event} BEGIN SELECT RAISE(ABORT, 'broken'); END`);
      await screens.apply();
      expect((await screens.readStanding()).result).toBeNull();
      await run('DROP TRIGGER broken');
      await screens.readAccount(standInKey, otherStatuspagePath);
      await screens.apply();

      expect(await listLeftoverTitles()).toEqual([
        'What the stopped import of Larkmoor from Instatus left here',
      ]);
    },
    60_000,
  );

  it('holds publishing when Statuspage is imported once more and stops once more', async () => {
    await stopStatuspage();
    await screens.readAccount(instatusStandInKey, otherInstatusPath);
    await screens.apply({ oldSubscribers: 'keep' });
    screens.access.clock.advance(3_700_000);
    await screens.signIn();

    await stopStatuspage(otherStatuspagePath);

    const { clock, server } = screens.access;
    expect(await isPublishingHeld(server.store.reader, clock.now().getTime())).toBe(true);
    expect(await screens.readText('/')).toContain('The import from Statuspage stopped');
  }, 60_000);

  it('tells what Instatus refused, and not in the form for the key of Statuspage', async () => {
    await screens.readAccount(standInKey, statuspageStartPath);
    await screens.readAccount('inst_sk_wrong', otherInstatusPath);
    expect(await screens.readText()).toContain('Instatus refused the API key.');

    const again = await screens.readText('/import?again=yes');
    expect(again).toContain('API key of Statuspage');
    expect(again).not.toContain('refused');
    expect(await screens.readText(otherInstatusPath)).toContain('Instatus refused the API key.');

    const { length: asked } = screens.statuspage.paths;
    const answer = await screens.post(
      importForms.read,
      { apiKey: instatusStandInKey },
      '/import?again=yes',
    );
    expect(answer.status).toBe(422);
    expect(screens.statuspage.paths).toHaveLength(asked);
  });

  it('shows nothing of a stopped reading of Statuspage while Instatus is asked', async () => {
    const stops: Array<Promise<void>> = [];
    screens.onRequest = (path): void => {
      if (path.includes('/incident_templates')) stops.push(screens.stopServer());
    };
    await screens.post(importForms.read, { apiKey: standInKey }, statuspageStartPath);
    await screens.finishWork();
    await Promise.all(stops);
    await screens.startServer();
    expect((await screens.readStanding()).stage).toBe('reading');

    const readings: Array<Promise<string>> = [];
    screens.onRequest = (path): void => {
      if (path.startsWith('/v2/pages')) readings.push(screens.readText());
    };
    await screens.readAccount(instatusStandInKey, otherInstatusPath);

    const first = (await readings[0]) ?? '';
    expect(first).toContain('Reading your page at Instatus');
    expect(first).toContain('Finding your page');
    expect(first).not.toContain('by now');
  });

  it('keeps the key of Instatus nowhere', async () => {
    const shown: Array<Promise<string>> = [];
    const texts: string[] = [];
    screens.onRequest = (): void => void shown.push(screens.readHtml(), readDatabase());
    texts.push(await (await screens.readAccount(instatusStandInKey, instatusStartPath)).text());
    texts.push(await screens.readHtml());
    await screens.apply({ oldSubscribers: 'keep' });
    texts.push(await screens.readHtml(), await readDatabase(), screens.log.join('\n'));
    texts.push(screens.instatus?.urls.join('\n') ?? '');

    const said = [...texts, ...(await Promise.all(shown))].join('\n');
    expect(said).toContain('Larkmoor is imported');
    expect(said).not.toContain(instatusStandInKey);
    expect(screens.statuspage.paths).toEqual([]);
  }, 60_000);
});
