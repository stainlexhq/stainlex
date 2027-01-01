import { createStatusModule } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { InMemoryPublishTarget } from '../../../status/src/test-support/in-memory-publish-target.spec-support.js';
import {
  countPlanned,
  findComponentId,
  newDowntimeMarker,
  planDowntime,
  readDowntimeAt,
  sendDowntime,
} from '../test-support/downtime-screens.spec-support.js';
import { fillForm, IncidentScreens } from '../test-support/incident-screens.spec-support.js';
import { readWords } from '../test-support/sent-page.spec-support.js';

let screens: IncidentScreens;
beforeEach(async () => {
  screens = await IncidentScreens.open();
});
afterEach(async () => {
  await screens.close();
});

const inJanuary = { startDate: '10 Jan 2027', startTime: '22:00' };

/** Sends the form of an answer again, as the person's next press. */
async function sendAgain(
  answer: Response,
  values: Readonly<Record<string, string>> = {},
): Promise<Response> {
  return screens.submit(await answer.text(), newDowntimeMarker, values);
}

describe('the least a person must give (F50, task 1752)', () => {
  it('schedules with a title, one component and a start on 390 pixels', async () => {
    const answer = await sendDowntime(screens, {});

    expect(answer.status).toBe(303);
    const downtime = await readDowntimeAt(screens, answer.headers.get('Location') ?? '');
    expect(downtime).toMatchObject({
      ...{ state: 'scheduled', name: 'Database upgrade' },
      scheduledFor: Date.parse('2026-12-29T15:00:00Z'),
      scheduledUntil: Date.parse('2026-12-29T16:00:00Z'),
      components: [{ id: await findComponentId(screens, 'Payments API') }],
      steps: { start: { isOn: true }, end: { isOn: true }, release: { isOn: true } },
    });
    expect(downtime.updates[0]?.body).toBe(
      'We are doing planned work on Payments API, which may be unavailable during this time.',
    );
    const shown = readWords(await screens.follow(answer));
    expect(shown).toContain('Scheduled. It is on the page in about a minute.');
    expect(shown).toContain('Tue 29 Dec, 15:00 to 16:00');
  });

  it('asks for a component', async () => {
    const html = await screens.open('/downtime/new');
    const { path, form } = fillForm(html, newDowntimeMarker, { name: 'Upgrade' });

    const answer = await screens.send(path, form);

    const asked = await answer.text();
    expect(readWords(asked)).toContain('Tick at least one component.');
    // The keyboard goes on at the first box, whose group says what is missing.
    expect(asked).toMatch(/<input type="checkbox" name="part" value="\w+" autofocus>/);
    expect(asked.match(/ autofocus/g)).toHaveLength(1);
  });

  it('takes "Everything" for every component, and names them', async () => {
    const answer = await sendDowntime(screens, { all: 'on' });

    const downtime = await readDowntimeAt(screens, answer.headers.get('Location') ?? '');
    expect(downtime.components).toHaveLength(3);
    expect(downtime.updates[0]?.body).toBe(
      'We are doing planned work on Payments API, Webhooks and Dashboard, which may be unavailable during this time.',
    );
  });

  it('says that it starts and ends by itself, and promises no emails', async () => {
    const html = await screens.open('/downtime/new');

    expect(html).toMatch(/data-will="on on">[^<]*It starts and ends by itself\.</);
    expect(html).toMatch(/data-will="off off" hidden>[^<]*You start and finish it yourself/);
    expect(html).toContain('<span data-starting="yes">It says ');
    expect(html).toContain('<span data-ending="yes">It says ');
    // The menu of the admin has the subscribers; the form has not.
    const main = html.slice(html.indexOf('<main'));
    expect(readWords(main)).not.toMatch(/email|subscriber|team is told/i);
  });

  it('starts and ends by hand when the switches are off', async () => {
    const html = await screens.open('/downtime/new');
    const part = await findComponentId(screens, 'Payments API');
    const { path, form } = fillForm(html, newDowntimeMarker, { name: 'Upgrade', part });
    form.delete('isStarting');
    form.delete('isEnding');

    const answer = await screens.send(path, form);

    const downtime = await readDowntimeAt(screens, answer.headers.get('Location') ?? '');
    const { start, end, release } = downtime.steps;
    expect([start.isOn, end.isOn, release.isOn]).toEqual([false, false, true]);
    expect(await screens.follow(answer)).toMatch(/data-starting="no">Press/);
  });

  it('opens for an editor only', async () => {
    expect((await screens.request('/downtime/new', 'viewer')).status).toBe(403);
    expect(await screens.open('/downtime', 'viewer')).not.toContain('/downtime/new');
  });
});

describe('new downtime on the public page (F50, task 1752)', () => {
  it('is on the page within 90 seconds', async () => {
    const { server, parts, clock } = screens.access;
    const target = new InMemoryPublishTarget();
    const publisher = createStatusModule(parts).createPublishPass({
      ...{ store: server.store, target, isEmergencyFile: null },
      settings: { pageId: 'page', publicUrl: 'https://status.example.com/', generator: 'test' },
    });
    await publisher.publish();
    const savedAtMs = clock.now().getTime();
    expect((await sendDowntime(screens, {})).status).toBe(303);

    // At the latest, the pass of every minute takes it along.
    screens.wait(1);
    await publisher.publish();

    const page = (await target.read('index.html'))?.text ?? '';
    expect(readWords(page)).toContain('Database upgrade');
    expect(readWords(page)).toContain('Tuesday 29 December, 15:00 to 16:00');
    expect(clock.now().getTime() - savedAtMs).toBeLessThanOrEqual(90_000);
  });
});

describe('the time of new downtime (F50, task 1752)', () => {
  it('shows the time in my zone, in UTC and in the page zone', async () => {
    screens.zoneCookie = 'Asia/Calcutta';
    const answer = await sendDowntime(screens, inJanuary);

    expect(answer.status).toBe(422);
    const asked = await answer.text();
    expect(readWords(asked)).toContain('Your time: Kolkata');
    expect(readWords(asked)).toContain(
      "We read this as Sunday 10 January 2027, 22:00 to 23:00. 16:30 UTC. 16:30 in London, the page's time. Is that right?",
    );

    const saved = await screens.submit(asked, newDowntimeMarker, {});
    const { scheduledFor } = await readDowntimeAt(screens, saved.headers.get('Location') ?? '');
    expect(new Date(scheduledFor).toISOString()).toBe('2027-01-10T16:30:00.000Z');
    expect(readWords(await screens.follow(saved))).toContain(
      "Your time (Kolkata). 16:30 UTC. 16:30 in London, the page's time.",
    );
  });

  it('asks for the zone without a script, and takes the zone of the page until then', async () => {
    const html = await screens.open('/downtime/new');
    expect(readWords(html)).toContain("The page's time: London");
    expect(html).toContain('<option selected>Europe/London</option>');

    const answer = await sendDowntime(screens, { ...inJanuary, chosenZone: 'America/New_York' });

    const asked = readWords(await answer.text());
    expect(asked).toContain('Your time: New York');
    expect(asked).toContain('22:00 to 23:00. 03:00 UTC on Monday.');
  });

  it('says beside the day that its year cannot be', async () => {
    const asked = await sendDowntime(screens, { startDate: '10 Jan 9999', startTime: '22:00' });
    const answer = await screens.submit(await asked.text(), newDowntimeMarker, {});

    expect(answer.status).toBe(422);
    expect(readWords(await answer.text())).toContain('Write a year from 2000 to 2100.');
  });

  it('offers the second 01:30 on the day it happens twice', async () => {
    const asked = await sendDowntime(screens, { startDate: '31 Oct 2027', startTime: '01:30' });
    const html = await asked.text();
    expect(readWords(html)).toContain('01:30 happens twice on 31 October. Which one?');
    expect(readWords(html)).toContain('01:30 (UTC+1) to 01:30 (UTC+0)');

    const second = await screens.submit(html, newDowntimeMarker, { which: 'second' });
    const saved = await sendAgain(second);

    const address = saved.headers.get('Location') ?? '';
    const { scheduledFor } = await readDowntimeAt(screens, address);
    expect(new Date(scheduledFor).toISOString()).toBe('2027-10-31T01:30:00.000Z');
    const change = await screens.open(`${address.split('?')[0] ?? ''}?edit=details`);
    expect(change).toContain('name="which" value="second" checked');
  });

  it('says where a start went that does not exist', async () => {
    const answer = await sendDowntime(screens, { startDate: '28 Mar 2027', startTime: '01:30' });

    expect(readWords(await answer.text())).toContain(
      '01:30 does not exist on 28 March. The clocks go from 01:00 to 02:00 that night, so the start moved to 02:30.',
    );
  });

  it('asks whether it is running when the start is past', async () => {
    const answer = await sendDowntime(screens, { startDate: 'today', startTime: '13:30' });
    expect(answer.status).toBe(422);
    const asked = await answer.text();
    expect(readWords(asked)).toContain('13:30 today has passed. Is it running now?');
    expect(await countPlanned(screens)).toBe(0);

    const started = await screens.submit(asked, newDowntimeMarker, { isRunning: 'yes' });

    const downtime = await readDowntimeAt(screens, started.headers.get('Location') ?? '');
    const startedAt = Date.parse('2026-12-29T13:30:00Z');
    expect(downtime).toMatchObject({ state: 'in_progress', startedAt });
    const [component] = await screens.content.components.list('page');
    expect(component?.shownStatus).toBe('under_maintenance');
  });

  it('refuses a window that is over already', async () => {
    const answer = await sendDowntime(screens, { startDate: 'today', startTime: '10:00' });

    expect(answer.status).toBe(422);
    expect(readWords(await answer.text())).toContain('This has started and ended already.');
  });

  it('asks which day a date with two readings is', async () => {
    const answer = await sendDowntime(screens, { startDate: '10/01/2027', startTime: '22:00' });
    const question = await answer.text();
    expect(readWords(question)).toContain('Which day is 10/01/2027?');

    const chosen = await screens.submit(question, newDowntimeMarker, { startDay: '2027-01-10' });

    expect(readWords(await chosen.text())).toContain('We read this as Sunday 10 January 2027');
  });

  it('shows an overlap once and does not refuse it', async () => {
    await planDowntime(screens, { name: 'New address' });
    const shown = await (await sendDowntime(screens, inJanuary)).text();
    expect(readWords(shown)).toContain(
      'New address is planned on Payments API at the same time, 22:00 to 23:00. You can still schedule this one.',
    );

    expect((await screens.submit(shown, newDowntimeMarker, {})).status).toBe(303);
    expect(await countPlanned(screens)).toBe(2);
  });
});

describe('text is never lost, and nothing is made twice (F50, task 1752)', () => {
  it('keeps every value when something is wrong', async () => {
    const part = await findComponentId(screens, 'Webhooks');
    const texts = { startDate: 'next week', startTime: '25:00', message: 'Mine' };
    const values = { ...texts, length: '2 hours' };

    const answer = await sendDowntime(screens, { ...values, name: ' ' }, 'Webhooks');
    const html = await answer.text();

    expect(answer.status).toBe(422);
    expect(readWords(html)).toContain('"next week" is not a date we can read.');
    expect(readWords(html)).toContain('"25:00" is not a time we can read.');
    const { form } = fillForm(html, newDowntimeMarker, {});
    const kept = [...Object.keys(values), 'part'].map((name) => form.get(name));
    expect(kept).toEqual([...Object.values(values), part]);
  });

  it('makes one downtime from a double click, and from a press after a lost answer', async () => {
    const html = await screens.open('/downtime/new');
    const part = await findComponentId(screens, 'Payments API');
    const { path, form } = fillForm(html, newDowntimeMarker, { name: 'Upgrade', part });

    const answers = [await screens.send(path, form), await screens.send(path, form)];

    expect(answers[0]?.headers.get('Location')).toBe(answers[1]?.headers.get('Location'));
    // By now its start has passed, but the same press is still answered with what it made.
    screens.wait(60);
    const late = await screens.send(path, form);
    expect(late.headers.get('Location')).toBe(answers[0]?.headers.get('Location'));

    form.set('name', 'Another upgrade');
    const changed = await screens.send(path, form);
    expect(changed.status).toBe(409);
    expect(readWords(await changed.text())).toContain('This form was sent before');
    expect(await countPlanned(screens)).toBe(1);
  });

  it('keeps the text when a component was archived meanwhile', async () => {
    const html = await screens.open('/downtime/new');
    const part = await findComponentId(screens, 'Payments API');
    await screens.content.components.archive(screens.asMember('owner'), part);

    const values = { name: 'Upgrade', part, message: 'Mine' };
    const answer = await screens.submit(html, newDowntimeMarker, values);
    const shown = await answer.text();

    expect(answer.status).toBe(422);
    expect(readWords(shown)).toContain('A component was archived in the meantime.');
    expect(fillForm(shown, newDowntimeMarker, {}).form.get('message')).toBe('Mine');
  });
});
