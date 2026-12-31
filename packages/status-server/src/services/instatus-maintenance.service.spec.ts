import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import type { IJsonObject } from '../interfaces/i-json-value.js';
import type { HostAnswer, HostRule } from '../test-support/fake-guarded-fetch.spec-support.js';
import {
  instatusStandInKey,
  readInstatusAccount,
} from '../test-support/instatus-stand-in.spec-support.js';
import { InstatusWorld } from '../test-support/instatus-world.spec-support.js';

/** One that is over: only its own page can prove it. */
const pierId = 'cm0maintpast0000000000000';

/** One that was over before its start. */
const calledOffId = 'cm0maintcancelled00000000';

const pageOrigin = 'https://larkmoor.instatus.com';

let world: InstatusWorld;

beforeEach(async () => {
  world = await InstatusWorld.open();
});

afterEach(() => world.close());

/** @returns the names of the maintenances that come over, and of those that stay behind. */
async function readMaintenances(): Promise<Record<'staged' | 'left' | 'kept', string[]>> {
  const { importId } = await world.read();
  const events = await world.listDocuments(importId, ImportItemKind.incident);
  const { keptMaintenances, unprovenMaintenances } = (await world.readFacts(importId)).left;
  return {
    staged: events
      .filter((one) => one.scheduled_for !== null)
      .map(({ name }) => name)
      .toSorted(),
    left: [...unprovenMaintenances.names],
    kept: [...keptMaintenances.names],
  };
}

/** @returns the addresses of maintenances that were asked for. */
function listAsked(): string[] {
  return world.images.requests
    .map(({ address }) => address.replace(pageOrigin, ''))
    .filter((path) => path.startsWith('/cm0maint') || path === '/v3/summary.json');
}

/** Starts again with other maintenances. */
async function openWith(change: (maintenances: IJsonObject[]) => IJsonObject[]): Promise<void> {
  const account = readInstatusAccount();
  account.maintenances = change(account.maintenances);
  await world.close();
  world = await InstatusWorld.open(account);
}

const notShown: ReadonlyArray<[string, HostRule]> = [
  [
    'leads to the front page',
    (): HostAnswer => ({ text: 'Repainting the pier', address: `${pageOrigin}/` }),
  ],
  ['does not say its name', (): HostAnswer => ({ text: '<h1>Repainting the piers</h1>' })],
  [
    'has its name only for a script',
    (): HostAnswer => ({ text: '<script>"Repainting the pier"</script>' }),
  ],
  ['answers 404', (): HostAnswer => ({ status: 404, text: 'Repainting the pier' })],
  ['answers 500', (): HostAnswer => ({ status: 500 })],
  ['answers 429', (): HostAnswer => ({ status: 429 })],
];

describe('InstatusMaintenanceService (F50, task 1908)', () => {
  it('brings over what the public page shows, and names one that was called off', async () => {
    expect(await readMaintenances()).toEqual({
      staged: ['Changing the lamp', 'Oiling the winch', 'Repainting the pier'],
      ...{ left: ['Moving the buoy'], kept: [] },
    });
  });

  it.each(notShown)('leaves one behind whose public page %s', async (_name, rule) => {
    world.answerMaintenancePage = rule;

    const { left, staged } = await readMaintenances();

    expect(staged).not.toContain('Repainting the pier');
    expect(left).toContain('Repainting the pier');
    await world.importAll();
    expect(JSON.stringify(await world.readPublicModel())).not.toContain('Repainting the pier');
  });

  it('leaves a private one behind that is still to come', async () => {
    world.instatus.account.unlistedIds.push('cm0maintcoming00000000000');

    const { left, staged } = await readMaintenances();

    expect(staged).toEqual(['Oiling the winch', 'Repainting the pier']);
    expect(left).toEqual(['Moving the buoy', 'Changing the lamp']);
  });

  it.each(notShown)('keeps one that is here when its public page %s later', async (_name, rule) => {
    await world.importAll();
    const before = await world.readPublicModel();
    world.access.clock.advance(60_000);
    world.answerMaintenancePage = rule;

    const { kept } = await readMaintenances();
    const { added, refreshed } = await world.importAll();

    expect(kept).toEqual(['Repainting the pier']);
    expect({ added, refreshed }).toEqual({ added: [], refreshed: [] });
    expect((await world.readPublicModel()).events).toEqual(before.events);
  });

  it('asks the summary for what is active, and one by one only for the rest', async () => {
    await world.read();

    expect(listAsked()).toEqual([
      '/v3/summary.json',
      `/${pierId}`,
      // A lasting 500 is what one that was called off gives.
      ...Array.from({ length: 3 }, () => `/${calledOffId}`),
    ]);
    expect(JSON.stringify(world.images.requests)).not.toContain(instatusStandInKey);
  });

  it('asks one by one when the summary cannot be read', async () => {
    world.answerSummary = (): HostAnswer => ({ text: '<html></html>' });

    const { staged } = await readMaintenances();

    expect(staged).toHaveLength(3);
    expect(new Set(listAsked()).size).toBe(5);
  });

  it('repeats a trouble that passes', async () => {
    const answers: HostAnswer[] = [{ status: 429, retryAfter: '20' }, { status: 502 }];
    const { answerMaintenancePage } = world;
    world.answerMaintenancePage = (path): ReturnType<HostRule> =>
      path === `/${pierId}`
        ? (answers.shift() ?? answerMaintenancePage(path))
        : answerMaintenancePage(path);

    expect((await readMaintenances()).staged).toContain('Repainting the pier');
  });

  it('needs 300 questions for 300 past ones, and none of them twice after a stop', async () => {
    await openWith((maintenances) =>
      Array.from({ length: 300 }, (_value, place) => ({
        ...maintenances[0],
        id: `cm0maint${String(place).padStart(17, '0')}`,
      })),
    );
    const stop = new AbortController();
    const { answerMaintenancePage } = world;
    world.answerMaintenancePage = (path): ReturnType<HostRule> => {
      if (listAsked().length === 150) stop.abort();
      return answerMaintenancePage(path);
    };

    expect((await world.read(stop.signal)).isComplete).toBe(false);
    const { staged } = await readMaintenances();

    expect(staged).toHaveLength(300);
    expect(listAsked()).toHaveLength(300);
  });

  it('knows one as called off when its page is there after all', async () => {
    world.answerMaintenancePage = (): HostAnswer => ({ text: 'Moving the buoy' });

    await world.importAll();

    const { events } = await world.readPublicModel();
    expect(events.find(({ name }) => name === 'Moving the buoy')?.state).toBe('cancelled');
  });
});
