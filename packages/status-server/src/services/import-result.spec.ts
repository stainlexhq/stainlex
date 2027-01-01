import { afterEach, describe, expect, it, vi } from 'vitest';

import { ImportScreens } from '../test-support/import-screens.spec-support.js';
import { readWords } from '../test-support/sent-page.spec-support.js';
import {
  type IStandInAccount,
  readRecordedAccount,
  standInKey,
} from '../test-support/statuspage-stand-in.spec-support.js';
import type { IStatuspageIncident } from '../interfaces/i-statuspage-incident.js';
import type * as pauseFile from './pause.function.js';

// Nobody waits for Statuspage here.
vi.mock('./pause.function.js', async (importOriginal) => {
  const { pause } = await importOriginal<typeof pauseFile>();
  return { pause: (_durationMs: number, signal: AbortSignal): Promise<void> => pause(0, signal) };
});

let screens: ImportScreens;

afterEach(() => screens.close());

/** Imports the account as it is now. @returns the panels of the report by their headings. */
async function importAll(path?: string): Promise<ReadonlyMap<string, string>> {
  await screens.readAccount(standInKey, path);
  await screens.apply();
  const html = await screens.readHtml();
  const panels = html.split('<h2 class="panel-title">').slice(1);
  return new Map(
    panels.map((panel) => {
      const end = panel.indexOf('</h2>');
      return [panel.slice(0, end), readWords(panel.slice(end))];
    }),
  );
}

/** Imports the account once more. */
function importAgain(): Promise<ReadonlyMap<string, string>> {
  // The second import comes on another day, as in life.
  screens.access.clock.advance(60_000);
  return importAll('/import?again=yes');
}

/** @returns the account that Statuspage has, to change it. */
function changeAccount(): IStandInAccount {
  return screens.statuspage.account;
}

/** @returns a copy of an incident under another name. */
function copyIncident(incident: IStatuspageIncident, name: string): IStatuspageIncident {
  const updates = incident.incident_updates.map((one, place) => ({
    ...one,
    id: `newupdate${String(place).padStart(3, '0')}`,
  }));
  return { ...incident, id: 'newincident1', name, incident_updates: updates };
}

describe('the report of an import (F50, task 1808)', () => {
  it('says in the past tense what the first import brought', async () => {
    screens = await ImportScreens.start(readRecordedAccount());
    const panels = await importAll();

    const carried = panels.get('What came over') ?? '';
    expect(carried).toContain('7 components');
    expect(carried).toMatch(/\d (?:is|are) open here/);
    expect(carried).toContain('is now the one colour of your page');
    expect(carried).toContain('Status updates about them are off until you switch them on here.');
    const all = [...panels.values()].join(' ');
    expect(all).not.toMatch(/will be open|will run|becomes|until then they come/i);
    expect(panels.has('What is new')).toBe(false);
  }, 60_000);

  it('names what a second import added, what it refreshed and what it left as it is', async () => {
    screens = await ImportScreens.start(readRecordedAccount());
    await importAll();
    const { components, incidents } = changeAccount();
    const [here, there] = components.filter(({ group }) => !group);
    const [incident] = incidents.filter(({ scheduled_for }) => scheduled_for === null);
    if (here === undefined || there === undefined || incident === undefined)
      throw new Error('None.');
    await screens.access.server.database.writeBatch([
      { sql: "UPDATE component SET name = 'Ours' WHERE id = ?1", values: [here.id] },
    ]);
    here.name = 'Changed on both sides';
    there.name = 'Renamed there';
    incidents.unshift(copyIncident(incident, 'New outage'));

    const panels = await importAgain();

    expect(panels.get('What is new')).toContain('1 incident New outage');
    expect(panels.get('What was refreshed')).toContain('1 component Renamed there');
    expect(panels.get('What to look at')).toContain('Changed on both sides');
    expect(panels.get('What to look at')).not.toContain('Renamed there');
    const text = await screens.readText();
    expect(text).toContain('Everything else is as it was.');
    expect(text).not.toContain('7 components');
  }, 60_000);

  it('gives a number in place of many names, and one line for an import that changed nothing', async () => {
    const account = readRecordedAccount();
    const [first] = account.components.filter(({ group }) => !group);
    if (first === undefined) throw new Error('None.');
    screens = await ImportScreens.start(account);
    await importAll();
    changeAccount().components.push(
      ...Array.from({ length: 12 }, (_value, place) => ({
        ...{ ...first, group_id: null, position: 50 + place },
        ...{ id: `another${String(place).padStart(5, '0')}`, name: `Another ${String(place)}` },
      })),
    );

    const many = await importAgain();
    expect(many.get('What is new')).toContain('12 components');
    expect(many.get('What is new')).not.toContain('Another 3');

    const none = await importAgain();
    expect(none.has('What is new')).toBe(false);
    expect(none.has('What was refreshed')).toBe(false);
    expect(await screens.readText()).toContain('Nothing is new since the last import.');
  }, 90_000);

  it('names only the one incident that was changed here, and puts many into one line', async () => {
    screens = await ImportScreens.start(readRecordedAccount());
    await importAll();
    const { database } = screens.access.server;
    const change = (where: string): Promise<unknown> =>
      database.writeBatch([
        {
          sql: `UPDATE incident SET name = name || ' (ours)' WHERE kind <> 'maintenance' ${where}`,
          values: [],
        },
      ]);
    await change("AND id = (SELECT MIN(id) FROM incident WHERE kind <> 'maintenance')");
    const one = await importAgain();
    expect((one.get('What to look at') ?? '').match(/Somebody changed it here/g)).toHaveLength(1);

    await change('');
    const many = await importAgain();
    expect((many.get('What to look at') ?? '').match(/Somebody changed it here/g)).toHaveLength(1);
    expect(many.get('What to look at')).toContain('10 things');
  }, 90_000);

  it('reads again what a stopped reading has had for more than an hour', async () => {
    screens = await ImportScreens.start(readRecordedAccount());
    screens.onRequest = (path): void => {
      if (path.includes('/subscribers')) void screens.stopServer();
    };
    await screens.readAccount();
    screens.onRequest = (): void => undefined;
    screens.access.clock.advance(6 * 24 * 60 * 60_000);
    await screens.signIn();
    const { incidents } = changeAccount();
    const [incident] = incidents;
    if (incident === undefined) throw new Error('None.');
    incidents.unshift(copyIncident(incident, 'After the stop'));

    await screens.startServer();
    const panels = await importAll();

    expect(panels.size).toBeGreaterThan(0);
    expect(await screens.query("SELECT id FROM incident WHERE name = 'After the stop'")).toEqual([
      { id: 'newincident1' },
    ]);
  }, 60_000);
});
