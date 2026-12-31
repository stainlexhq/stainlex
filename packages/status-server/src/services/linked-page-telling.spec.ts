import { IncidentState, LinkedPageState } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { statuspageSummary } from '../../../status/src/test-support/linked-answers.spec-support.js';
import { deadPage, type HostRule } from '../test-support/fake-guarded-fetch.spec-support.js';
import { LinkedPageWorld } from '../test-support/linked-page-world.spec-support.js';

/** A Statuspage that says that everything is down. */
const brokenPage: HostRule = (path) =>
  path === '/api/v2/summary.json'
    ? { text: statuspageSummary.replace(/"indicator":\s*"\w+"/u, '"indicator":"critical"') }
    : { status: 404 };

let world: LinkedPageWorld;

beforeEach(async () => {
  world = await LinkedPageWorld.open();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
});

afterEach(async () => {
  vi.useRealTimers();
  await world.screens.close();
});

/** @returns how many things there are to tell people. */
async function countNotices(): Promise<number> {
  const rows = await world.screens.access.server.database.readAll<object>({
    sql: 'SELECT 1 FROM notice',
    values: [],
  });
  return rows.length;
}

describe('the subscribers of a hub (F50, task 1799)', () => {
  it('sends no mail when the state of a listed page changes, and one for an incident of its own', async () => {
    const { access, content } = world.screens;
    await access.server.database.writeBatch([
      {
        sql: `INSERT INTO subscriber (id, pageId, channel, address, addressHash, state, isWholePage, linkToken, createdAt, consentJson)
          VALUES ('p1', 'page', 'email', 'p1@example.com', 'hash1', 'active', 1, 't1', 0, '{}')`,
        values: [],
      },
    ]);
    await world.addPages(1);
    await world.tickMinutes(1);
    const states = [(await world.show('Vendor 0')).state];
    for (const rule of [brokenPage, deadPage]) {
      world.guardedFetch.rules.set('vendor0.example.com', rule);
      // Longer than a state is kept for a page that does not answer.
      await world.tickMinutes(6);
      states.push((await world.show('Vendor 0')).state);
    }
    expect(states).toEqual([
      ...[LinkedPageState.operational, LinkedPageState.majorOutage, LinkedPageState.unknown],
    ]);
    expect(await countNotices()).toBe(0);

    await content.incidents.open(world.screens.asMember('owner'), {
      ...{ state: IncidentState.investigating, name: 'Our own news', message: 'We know.' },
      components: [],
    });
    expect(await countNotices()).toBe(1);
  });
});
