import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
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
import { standInKey } from '../test-support/statuspage-stand-in.spec-support.js';
import { isPublishingHeld } from './import-hold.function.js';
import type * as pauseFile from './pause.function.js';

// Nobody waits for a service here.
vi.mock('./pause.function.js', async (importOriginal) => {
  const { pause } = await importOriginal<typeof pauseFile>();
  return { pause: (_durationMs: number, signal: AbortSignal): Promise<void> => pause(0, signal) };
});

const otherInstatusPath = `${instatusStartPath}&again=yes`;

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
    await screens.readAccount(standInKey, statuspageStartPath);
    await run(
      "CREATE TRIGGER broken BEFORE INSERT ON incident BEGIN SELECT RAISE(ABORT, 'broken'); END",
    );
    await screens.apply();
    await run('DROP TRIGGER broken');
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
