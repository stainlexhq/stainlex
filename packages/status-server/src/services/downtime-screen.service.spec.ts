import { type IDowntimeOpening, IncidentState } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  changeMarker,
  findComponentId,
  hourMs,
  newDowntimeMarker,
  planDowntime,
  plannedStart,
  readDowntimeAt,
} from '../test-support/downtime-screens.spec-support.js';
import { fillForm, IncidentScreens } from '../test-support/incident-screens.spec-support.js';
import { readWords } from '../test-support/sent-page.spec-support.js';

const updateMarker = 'name="action" value="update"';

let screens: IncidentScreens;
beforeEach(async () => {
  screens = await IncidentScreens.open();
});
afterEach(async () => {
  await screens.close();
});

/** Presses a button of one press on the screen of a downtime. */
function press(html: string, action: string): Promise<Response> {
  return screens.submit(html, `name="action" value="${action}"`, { action });
}

/** Makes downtime that has run since 14:00, and gives its address. */
function runDowntime(parts: Partial<IDowntimeOpening> = {}): Promise<string> {
  const scheduledFor = Date.parse('2026-12-29T14:00:00Z');
  const window = { scheduledFor, scheduledUntil: scheduledFor + hourMs };
  return planDowntime(screens, { ...window, state: IncidentState.inProgress, ...parts });
}

/** Finishes a downtime as somebody else. */
async function finishElsewhere(address: string): Promise<void> {
  const { id } = await readDowntimeAt(screens, address);
  const { downtimes } = screens.content;
  await downtimes.update(screens.asMember('owner'), id, { state: IncidentState.completed });
}

/** @returns what the button for half an hour more sends. */
function findExtension(html: string): string {
  return /value="(extend:\d+)">\+30 min/.exec(html)?.[1] ?? '';
}

/** @returns what the page shows for the first component. */
async function readShownStatus(): Promise<string | undefined> {
  return (await screens.content.components.list('page'))[0]?.shownStatus;
}

describe('the buttons of one press (F50, task 1752)', () => {
  it('starts and finishes it with one press each', async () => {
    const address = await planDowntime(screens);
    const planned = await screens.open(address);
    expect(readWords(planned)).toContain('Sun 10 Jan, 22:00 to 23:00');

    const running = await screens.follow(await press(planned, 'start'));
    expect(readWords(running)).toContain('Started.');
    expect(await readShownStatus()).toBe('under_maintenance');

    const finished = await screens.follow(await press(running, 'finish'));
    expect(readWords(finished)).toContain('Database upgrade Completed');
    expect(await readShownStatus()).toBe('operational');
    const { updates } = await readDowntimeAt(screens, address);
    expect(updates.slice(1).map(({ body }) => body)).toEqual([
      'The maintenance has begun.',
      'The maintenance is finished.',
    ]);
  });

  it('extends it with one press, and a double click adds nothing more', async () => {
    const address = await runDowntime();
    const html = await screens.open(address);
    expect(readWords(html)).toContain('+30 min makes it end at 15:30, +1 h at 16:00.');
    const { form } = fillForm(html, 'value="finish"', { action: findExtension(html) });

    const answers = [await screens.send(address, form), await screens.send(address, form)];

    expect(answers.map(({ status }) => status)).toEqual([303, 303]);
    const { scheduledUntil } = await readDowntimeAt(screens, address);
    expect(new Date(scheduledUntil).toISOString()).toBe('2026-12-29T15:30:00.000Z');
  });

  it('counts more time from now once the end has passed', async () => {
    const address = await runDowntime();
    const early = await screens.open(address);
    screens.wait(120);

    const late = readWords(await screens.open(address));
    expect(late).toContain('Was to end at 15:00');
    expect(late).toContain('+30 min makes it end at 16:43');

    // A screen that was open since would extend it to a time that has passed.
    const answer = await press(early, findExtension(early));
    expect(answer.status).toBe(409);
    expect(readWords(await answer.text())).toContain('That end has passed in the meantime.');
  });

  it('asks before it cancels, also when the sign-in is not recent', async () => {
    const address = await planDowntime(screens);
    screens.wait(180);
    const html = await screens.open(address);
    expect(readWords(html)).toContain('Cancel Database upgrade?');

    const cancelled = await screens.submit(html, 'name="action" value="cancel"', {});

    const words = readWords(await screens.follow(cancelled));
    expect(words).toContain('Cancelled. The page says so in about a minute.');
    expect(words).toContain('Was planned for Sun 10 Jan, 22:00 to 23:00');
  });

  it('does nothing over somebody else, and says who came first', async () => {
    const address = await runDowntime();
    const html = await screens.open(address);
    await finishElsewhere(address);

    const answer = await press(html, findExtension(html));

    expect(answer.status).toBe(409);
    const words = readWords(await answer.text());
    expect(words).toContain('The owner changed this downtime while you were looking at it.');
    expect(words).toContain('Nothing was done.');
    expect(words).toContain('Database upgrade Completed');
  });

  it('leaves the components under maintenance when the switch is off', async () => {
    const html = await screens.open(await runDowntime({ isReleasingComponents: false }));
    expect(readWords(html)).toContain(
      'The components stay "Under maintenance" until somebody sets them back.',
    );

    await press(html, 'finish');

    expect(await readShownStatus()).toBe('under_maintenance');
  });
});

describe('an update of a running downtime (F50, task 1752)', () => {
  it('is posted, and needs a text', async () => {
    const html = await screens.open(await runDowntime());
    const empty = await screens.submit(html, updateMarker, { message: '' });
    expect(readWords(await empty.text())).toContain('Write what readers should know.');

    const values = { message: 'Half way.', state: 'verifying' };
    const posted = await screens.submit(html, updateMarker, values);

    const words = readWords(await screens.follow(posted));
    expect(words).toContain('Database upgrade Verifying');
    expect(words).toContain('Half way.');
  });

  it('keeps its text when somebody finished the downtime first', async () => {
    const address = await runDowntime();
    const html = await screens.open(address);
    await finishElsewhere(address);

    const answer = await screens.submit(html, updateMarker, { message: 'My text' });

    expect(answer.status).toBe(409);
    expect(await answer.text()).toContain('My text</textarea>');
  });
});

describe('the form that changes a downtime (F50, task 1752)', () => {
  it('moves the window and leaves the rest alone', async () => {
    const address = await planDowntime(screens);
    const html = await screens.open(`${address}?edit=details`);

    const asked = await screens.submit(html, changeMarker, { startDate: '11 Jan 2027' });
    const saved = await screens.submit(await asked.text(), changeMarker, {});

    expect(saved.status).toBe(303);
    const downtime = await readDowntimeAt(screens, address);
    expect(downtime.scheduledFor).toBe(plannedStart + 24 * hourMs);
    expect(downtime.scheduledUntil).toBe(plannedStart + 25 * hourMs);
    expect(downtime.updates).toHaveLength(1);
  });

  it('writes nothing when nothing was changed', async () => {
    const address = await planDowntime(screens);
    const before = await readDowntimeAt(screens, address);
    const html = await screens.open(`${address}?edit=details`);

    const saved = await screens.submit(html, changeMarker, {});

    expect(saved.status).toBe(303);
    expect(await readDowntimeAt(screens, address)).toEqual(before);
  });

  it('changes only the title and the end once it has begun', async () => {
    const address = await runDowntime();
    const html = await screens.open(`${address}?edit=details`);
    expect(html).not.toContain('id="startDate"');

    const values = { name: 'Longer upgrade', length: '3 hours' };
    const asked = await screens.submit(html, changeMarker, values);
    const saved = await screens.submit(await asked.text(), changeMarker, {});

    expect(saved.status).toBe(303);
    const downtime = await readDowntimeAt(screens, address);
    expect(downtime.name).toBe('Longer upgrade');
    expect(new Date(downtime.scheduledUntil).toISOString()).toBe('2026-12-29T17:00:00.000Z');
  });

  it('shows both versions when somebody else came first, and takes back nothing of theirs', async () => {
    const address = await planDowntime(screens);
    const html = await screens.open(`${address}?edit=details`);
    const { id } = await readDowntimeAt(screens, address);
    await screens.content.downtimes.change(screens.asMember('owner'), id, { name: 'Theirs' });

    const answer = await screens.submit(html, changeMarker, { message: 'Mine' });

    expect(answer.status).toBe(409);
    const both = await answer.text();
    expect(readWords(both)).toContain('The owner changed this downtime');
    const { form } = fillForm(both, changeMarker, {});
    expect([form.get('name'), form.get('message')]).toEqual(['Theirs', 'Mine']);
    await screens.submit(both, changeMarker, {});
    const downtime = await readDowntimeAt(screens, address);
    expect([downtime.name, downtime.updates.at(-1)?.body]).toEqual(['Theirs', 'Mine']);
  });

  it('offers the text again as new downtime when it was deleted meanwhile', async () => {
    const address = await planDowntime(screens);
    const html = await screens.open(`${address}?edit=details`);
    const { id } = await readDowntimeAt(screens, address);
    await screens.content.downtimes.delete(screens.asMember('owner'), id);

    const answer = await screens.submit(html, changeMarker, { message: 'Mine' });

    expect(answer.status).toBe(409);
    const { form, path } = fillForm(await answer.text(), newDowntimeMarker, {});
    expect(path).toBe('/downtime/new');
    const kept = ['name', 'message', 'startDate', 'part'].map((name) => form.get(name));
    const part = await findComponentId(screens, 'Payments API');
    expect(kept).toEqual(['Database upgrade', 'Mine', '10 Jan 2027', part]);
  });
});

describe('the list of downtime (F50, task 1752)', () => {
  it('shows what runs, what is planned and what is past, in my time', async () => {
    screens.zoneCookie = 'America/New_York';
    await planDowntime(screens);
    await runDowntime();
    const old = await screens.open(await planDowntime(screens, { name: 'Old plan' }));
    await screens.submit(old, 'name="action" value="cancel"', {});

    const words = readWords(await screens.open('/downtime'));

    expect(words).toContain('Times are your time (New York).');
    expect(words).toContain('Planned to end 10:00. Payments API.');
    expect(words).toContain('Sun 10 Jan, 17:00 to 18:00. Payments API.');
    expect(words).toMatch(/Past Old plan .* Cancelled/);
  });
});
