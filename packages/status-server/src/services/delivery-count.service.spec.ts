import { DeliveryState } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { IncidentScreens } from '../test-support/incident-screens.spec-support.js';
import {
  addPeople,
  openTellingScreens,
  readMain,
  release,
  runSql,
} from '../test-support/telling-screens.spec-support.js';

let screens: IncidentScreens;
beforeEach(async () => {
  screens = await openTellingScreens();
});
afterEach(async () => {
  await screens.close();
});

/** Puts some people's message into a state, beginning with the first who has none yet. */
async function moveTo(state: DeliveryState, count: number): Promise<void> {
  await runSql(
    screens,
    `UPDATE delivery SET state = ?1, reason = 'test' WHERE rowid IN (
      SELECT rowid FROM delivery WHERE reason IS NULL ORDER BY rowid LIMIT ?2)`,
    [state, count],
  );
}

describe('what became of telling people (F50, task 1796)', () => {
  it('counts waiting, sent, refused, replaced and dropped', async () => {
    await addPeople(screens, 'p', 1_100);
    const address = await screens.openIncident();
    expect(readMain(await screens.open(address))).toContain('About to go out.');
    await release(screens);
    expect(readMain(await screens.open(address))).toContain('1,100 waiting.');

    await moveTo(DeliveryState.sent, 1_010);
    await moveTo(DeliveryState.sending, 5);
    await moveTo(DeliveryState.refused, 4);
    await moveTo(DeliveryState.replaced, 3);
    await moveTo(DeliveryState.dropped, 2);
    await moveTo(DeliveryState.expired, 7);
    await moveTo(DeliveryState.uncertain, 1);
    const all =
      '1,010 sent, 73 waiting, 4 refused by their email provider, 3 got a newer update instead, 2 no longer needed, 7 not sent within four hours, 1 may not have arrived.';
    for (const role of ['viewer', 'editor']) {
      expect(readMain(await screens.open(address, role))).toContain(all);
    }

    // The messages are deleted after 30 days, and the counts stay.
    const counts = '{"refused":4,"sent":1096}';
    await runSql(screens, `UPDATE notice SET finishedAt = 1, countsJson = '${counts}'`);
    await runSql(screens, 'DELETE FROM delivery');
    const kept = readMain(await screens.open(address));
    expect(kept).toContain('1,096 sent, 4 refused by their email provider.');
  });

  it('says of each update that nobody was told, that nobody follows it, or that a newer one went in its place', async () => {
    const quiet = await screens.openIncident({ isTellingWanted: false });
    expect(readMain(await screens.open(quiet))).toContain('Nobody was told.');

    const lonely = await screens.openIncident();
    await release(screens);
    expect(readMain(await screens.open(lonely))).toContain('Nobody followed this.');

    await addPeople(screens, 'p', 2);
    const busy = await screens.openIncident();
    screens.wait(1);
    const more = { message: 'More.' };
    await screens.content.incidents.update(
      screens.asMember('owner'),
      busy.replace(/.*\//, ''),
      more,
    );
    await release(screens);
    const html = readMain(await screens.open(busy));
    expect(html).toContain('A newer update went out in its place.');
    expect(html).toContain('2 waiting.');
  });

  it('says on Home and at the incident that no email goes out, from what the team was told', async () => {
    const address = await screens.openIncident();
    const title = 'Status updates are not going out by email.';
    expect(readMain(await screens.open(address))).not.toContain(title);
    const at = screens.access.clock.now().getTime();
    await runSql(
      screens,
      "INSERT INTO stoppedPart (part, stoppedAt, isTold) VALUES ('email: emails to subscribers', ?1, 1)",
      [at],
    );
    expect(readMain(await screens.open(address))).toContain(
      `${title} Your email provider has taken nothing since 14:12.`,
    );
    const home = await screens.open('/');
    expect(readMain(home)).toContain(
      'Status updates by email It has not worked since 14:12. They wait, and are tried again by themselves for four hours.',
    );
    expect(home).toContain('<a class="row-title" href="/subscribers">Status updates by email</a>');
  });
});
