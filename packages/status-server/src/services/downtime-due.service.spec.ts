import { ChangeActorKind, type IDowntimeOpening, IncidentState } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  changeMarker,
  hourMs,
  planDowntime,
  readDowntimeAt,
} from '../test-support/downtime-screens.spec-support.js';
import { fillForm, IncidentScreens } from '../test-support/incident-screens.spec-support.js';
import { readWords } from '../test-support/sent-page.spec-support.js';

/** 45 minutes after the tests begin. */
const startMs = Date.parse('2026-12-29T15:00:00Z');

let isCaughtUp: boolean;
let screens: IncidentScreens;
beforeEach(async () => {
  isCaughtUp = true;
  screens = await IncidentScreens.open({
    catchUpGate: { isCaughtUp: () => Promise.resolve(isCaughtUp) },
    hasTeamAlerts: true,
  });
});
afterEach(async () => {
  await screens.close();
});

/** Plans downtime from 15:00 to 16:00, and gives its address. */
function plan(parts: Partial<IDowntimeOpening> = {}): Promise<string> {
  const window = { scheduledFor: startMs, scheduledUntil: startMs + hourMs };
  return planDowntime(screens, { ...window, ...parts });
}

/** Sets the clock to so many minutes after the planned start. */
function goTo(minutes: number): void {
  const { clock } = screens.access;
  clock.advance(startMs + minutes * 60_000 - clock.now().getTime());
}

/** Presses a button of one press. */
function press(html: string, action: string): Promise<Response> {
  return screens.submit(html, `name="action" value="${action}"`, { action });
}

/** Says that the checks of the component fail, as the monitor will (task 1763). */
async function failChecks(): Promise<void> {
  await screens.access.server.store.outsideWrites.write([
    {
      sql: `INSERT INTO signal (componentId, state) SELECT id, 'failing' FROM component WHERE name = 'Payments API'`,
      values: [],
    },
  ]);
}

describe('what the screen says of a planned time that has passed (F50, task 1754)', () => {
  it('says that the clock is about to start and to end it, and keeps the buttons', async () => {
    const address = await plan();
    goTo(0);
    const due = await screens.open(address);
    expect(readWords(due)).toContain('It starts by itself in about a minute.');

    const running = await screens.follow(await press(due, 'start'));
    expect(readWords(running)).toContain('Ends at 16:00, in 1 hour');
    goTo(60);
    const over = await screens.open(address);
    expect(readWords(over)).toContain('It ends by itself in about a minute.');
    expect((await press(over, 'finish')).status).toBe(303);
  });

  it('asks a person where the switches are off', async () => {
    const address = await plan({ isStartAutomatic: false, isEndAutomatic: false });
    goTo(0);
    const due = await screens.open(address);
    expect(readWords(due)).toContain('Press "Start now" when the work begins');
    const running = await screens.follow(await press(due, 'start'));
    expect(readWords(running)).toContain('Planned to end at 16:00');
    goTo(61);
    expect(readWords(await screens.open(address))).toContain('Press "Finish now" when the work is');
  });

  it('says why a step waits, and that it can be done now', async () => {
    const address = await plan();
    isCaughtUp = false;
    goTo(1);
    const waiting = await screens.open(address);
    expect(readWords(waiting)).toContain('The start is waiting.');

    const running = await press(waiting, 'start');

    expect(running.status).toBe(303);
    goTo(61);
    expect(readWords(await screens.open(address))).toContain('The end is waiting.');
    expect(readWords(await screens.open(address, 'reader'))).not.toContain('The end is waiting.');
  });

  it('asks what to do while checks still fail, and leads to a new incident', async () => {
    const address = await plan();
    goTo(0);
    await press(await screens.open(address), 'start');
    await failChecks();
    goTo(62);

    const html = await screens.open(address);

    expect(readWords(html)).toContain('The time is over, but Payments API still fails.');
    expect(html).not.toContain('value="finish"');
    const answer = await press(html, 'finishAndReport');
    expect(answer.headers.get('Location')).toBe('/incidents/new');
    expect((await readDowntimeAt(screens, address)).state).toBe('completed');
  });

  it('says of downtime that nobody started that it is not confirmed', async () => {
    const address = await plan({ isStartAutomatic: false });
    const { id } = await readDowntimeAt(screens, address);
    goTo(61);
    await screens.content.downtimes.update(screens.asMember('', ChangeActorKind.clock), id, {
      state: IncidentState.completed,
    });

    const words = readWords(await screens.open(address));

    expect(words).toContain('Ended, not confirmed. Nobody started it.');
    expect(words).not.toContain('It lasted');
  });
});

describe('what happens by itself on the downtime screens (F50, task 1754)', () => {
  it('names the time at which the team is told, unless it has passed', async () => {
    const soon = await screens.open(await plan());
    expect(soon).toContain('<li data-team hidden>');

    const later = await plan({
      scheduledFor: startMs + 6 * hourMs,
      scheduledUntil: startMs + 7 * hourMs,
    });
    expect(readWords(await screens.open(later))).toContain('18:00 The team is told');
  });

  it('changes the switches, the start only until it has begun', async () => {
    const address = await plan();
    const { path, form } = fillForm(
      await screens.open(`${address}?edit=details`),
      changeMarker,
      {},
    );
    form.delete('isStarting');
    form.delete('isEnding');
    expect((await screens.send(path, form)).status).toBe(303);
    const { steps } = await readDowntimeAt(screens, address);
    expect([steps.start.isOn, steps.end.isOn]).toEqual([false, false]);

    await press(await screens.open(address), 'start');
    const html = await screens.open(`${address}?edit=details`);
    expect(html).not.toContain('<input type="checkbox" name="isStarting"');
    const saved = await screens.submit(html, changeMarker, { isEnding: 'on' });

    expect(saved.status).toBe(303);
    expect((await readDowntimeAt(screens, address)).steps.end.isOn).toBe(true);
  });
});
