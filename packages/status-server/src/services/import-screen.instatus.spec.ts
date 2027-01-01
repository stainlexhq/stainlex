import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  importForms,
  ImportScreens,
  instatusStartPath,
} from '../test-support/import-screens.spec-support.js';
import { instatusPerson } from '../test-support/instatus-people-world.spec-support.js';
import {
  instatusPublicHost,
  instatusStandInKey,
  readInstatusAccount,
} from '../test-support/instatus-stand-in.spec-support.js';
import { readWords } from '../test-support/sent-page.spec-support.js';
import type * as pauseFile from './pause.function.js';

// Instatus is asked once in three seconds. Here nobody waits for that.
vi.mock('./pause.function.js', async (importOriginal) => {
  const { pause } = await importOriginal<typeof pauseFile>();
  return { pause: (_durationMs: number, signal: AbortSignal): Promise<void> => pause(0, signal) };
});

let screens: ImportScreens;

beforeEach(async () => {
  screens = await ImportScreens.startInstatus();
});

afterEach(() => screens.close());

/** Reads the account, and imports it. @returns every screen a person sees on the way. */
async function importOnce(): Promise<string[]> {
  await screens.readAccount(instatusStandInKey, `${instatusStartPath}&again=yes`);
  const preview = await screens.readHtml();
  await screens.apply(preview.includes('name="oldSubscribers"') ? { oldSubscribers: 'keep' } : {});
  return [preview, await screens.readHtml()];
}

/** @returns what the database has of the page, without the history of its changes. */
async function readContent(): Promise<object[][]> {
  const tables = ['component', 'componentGroup', 'incident', 'incidentUpdate', 'template'];
  return Promise.all(
    tables.map((table) => screens.query<object>(`SELECT * FROM "${table}" ORDER BY id`)),
  );
}

describe('the screen of an import from Instatus (F50, task 1910)', () => {
  it('imports the account of the stand-in, and a second run changes nothing', async () => {
    const readings: Array<Promise<string>> = [];
    screens.onRequest = (path): void => {
      if (path.includes('/incidents')) readings.push(screens.readText());
    };
    const [preview = '', done = ''] = (await importOnce()).map(readWords);
    const reading = (await readings[0]) ?? '';
    expect(reading).toContain('Reading your page at Instatus');
    expect(reading).toContain('about one question in three seconds');
    expect(preview).toContain('Import Larkmoor from Instatus');
    expect(preview).toContain('incidents that your page does not show');
    expect(done).toContain('Larkmoor is imported');
    expect(done).toContain('Import from Instatus again on the day you switch');
    for (const text of [reading, preview, done]) expect(text).not.toMatch(/statuspage/iu);
    expect(screens.statuspage.paths).toEqual([]);
    expect(await screens.query('SELECT name FROM page')).toEqual([{ name: 'Larkmoor' }]);

    const content = await readContent();
    screens.onRequest = (): void => undefined;
    const [, again = ''] = (await importOnce()).map(readWords);
    expect(again).toContain('Nothing is new since the last import.');
    expect(await readContent()).toEqual(content);
    expect(screens.log).toEqual([]);
  }, 60_000);

  it('says before the long reading that the key may not read subscribers', async () => {
    const readings: Array<Promise<string>> = [];
    screens.onRequest = (path): void => {
      if (path.includes('/outages')) readings.push(screens.readText());
    };
    await screens.readAccount(instatusStandInKey, instatusStartPath);
    const early = (await readings[0]) ?? '';
    expect(early).toContain('Your subscribers stay at Instatus');
    expect(early).toContain('Make a key with the role Member there and import again');
    const parts = early.split('How far it is')[1] ?? '';
    expect(parts).not.toContain('Subscribers');
    expect(await screens.readText()).toContain('Your subscribers stay at Instatus');
  });

  it('asks the one question, takes out who left there, and changes nothing the third time', async () => {
    const people = ['ada', 'bob'].map((name) => ({ ...instatusPerson(name) }));
    await screens.close();
    screens = await ImportScreens.startInstatus({ ...readInstatusAccount(), people });
    const readings: Array<Promise<string>> = [];
    screens.onRequest = (path): void => {
      if (path.includes('/subscribers') && !path.includes('per_page=1&')) {
        readings.push(screens.readText());
      }
    };
    const [preview = ''] = (await importOnce()).map(readWords);
    expect(await readings[0]).toMatch(/Uptime Read Subscribers (?:2 by now )?Reading/u);
    expect(preview).toContain('2 people are confirmed at Instatus');
    expect(preview).toContain('Keep them');
    expect(preview).toContain('Ask them first');
    const listPeople = (): Promise<object[]> =>
      screens.query<object>(
        "SELECT replace(address, '@example.com', '') AS id, state FROM subscriber ORDER BY 1",
      );
    expect(await listPeople()).toEqual([
      { id: 'ada', state: 'active' },
      { id: 'bob', state: 'active' },
    ]);

    people.pop();
    const [second = ''] = (await importOnce()).map(readWords);
    expect(second).toContain('1 person who left');
    expect(second).not.toContain('are confirmed at Instatus');
    expect(await listPeople()).toEqual([{ id: 'ada', state: 'active' }]);

    const content = await readContent();
    const [, third = ''] = (await importOnce()).map(readWords);
    expect(third).toContain('Nothing is new since the last import.');
    expect(await listPeople()).toEqual([{ id: 'ada', state: 'active' }]);
    expect(await readContent()).toEqual(content);
    expect(await screens.query('SELECT 1 FROM notice')).toEqual([]);
  }, 60_000);

  it('asks for the key of the same service again, and tells what went wrong there only', async () => {
    await screens.readAccount('inst_sk_wrong', instatusStartPath);
    const refused = await screens.readText();
    expect(refused).toContain('Instatus refused the API key.');
    expect(refused).toContain('API key of Instatus');
    const other = await screens.readText('/import?from=statuspage');
    expect(other).toContain('API key of Statuspage');
    expect(other).not.toContain('refused');
  });

  it('stops when the public page does not say what it shows, with the next step', async () => {
    screens.guardedFetch.rules.set(instatusPublicHost, () => ({ status: 503 }));
    await screens.readAccount(instatusStandInKey, instatusStartPath);
    const text = await screens.readText();
    expect(text).toContain('Your public page at Instatus did not say which components it shows.');
    expect(text).toContain('Open the page in a private window');
    expect(text).toContain('API key of Instatus');
    expect(text).not.toContain('What comes over');
    expect(await screens.query('SELECT 1 FROM page')).toEqual([]);
  });

  it('names Instatus where an import stopped, also at home', async () => {
    await screens.readAccount(instatusStandInKey, instatusStartPath);
    const { database } = screens.access.server;
    await database.writeBatch([
      {
        sql: "CREATE TRIGGER broken BEFORE INSERT ON incident BEGIN SELECT RAISE(ABORT, 'broken'); END",
        values: [],
      },
    ]);
    await screens.apply({ oldSubscribers: 'keep' });
    const sentence = 'The import from Instatus stopped before all incidents were here';
    expect(await screens.readText()).toContain(sentence);
    expect(await screens.readText()).toContain('read everything afresh from Instatus');
    expect(await screens.readText('/')).toContain(sentence);

    await database.writeBatch([{ sql: 'DROP TRIGGER broken', values: [] }]);
    await screens.post(importForms.goOn);
    await screens.finishWork();
    expect(await screens.readText()).toContain('Larkmoor is imported');
  });
});
