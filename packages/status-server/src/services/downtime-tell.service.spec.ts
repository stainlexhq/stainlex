import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { describeDowntimeTold } from '../browser/tell-text.js';
import type { IDowntimeTellPlan } from '../interfaces/i-downtime-telling.js';
import {
  changeMarker,
  findComponentId,
  newDowntimeMarker,
  planDowntime,
  readDowntimeAt,
  sendDowntime,
} from '../test-support/downtime-screens.spec-support.js';
import type { IncidentScreens } from '../test-support/incident-screens.spec-support.js';
import {
  addPeople,
  countRecipients,
  openTellingScreens,
  readMain,
  readRecipients,
  release,
  submitWithout,
} from '../test-support/telling-screens.spec-support.js';

const minuteMs = 60_000;

let screens: IncidentScreens;
beforeEach(async () => {
  screens = await openTellingScreens();
  await addPeople(screens, 'whole', 400);
  await addPeople(screens, 'api', 12, 'Payments API');
});
afterEach(async () => {
  await screens.close();
});

/** @returns the sentence for downtime that starts so many minutes from now. */
function describeAhead(minutes: number, plan: Partial<IDowntimeTellPlan> = {}): string {
  const all = { isReminding: true, isTellingStart: true, isTellingEnd: true };
  return describeDowntimeTold(
    { count: 412 },
    ...([
      {
        startMs: minutes * minuteMs,
        nowMs: 0,
        isNew: true,
        isTelling: true,
        telling: all,
        ...plan,
      },
      true,
    ] as const),
  ).sentence;
}

/** @returns whether people are told of the newest update of a downtime. */
async function isNewestTold(address: string): Promise<boolean | undefined> {
  return (await readDowntimeAt(screens, address)).updates.at(-1)?.isTellingWanted;
}

/** Presses a button of one press on the screen of a downtime. */
async function tap(address: string, action: string): Promise<string> {
  const html = await screens.open(address);
  const marker = action === 'cancel' ? 'value="cancel"' : `value="${action}`;
  const [, value = action] = new RegExp(`name="action" value="(${action}[^"]*)"`).exec(html) ?? [];
  return screens.follow(await screens.submit(html, marker, { action: value }));
}

describe('the sentence about planned downtime (F50, task 1796)', () => {
  it('says each moment at which people hear, by the rules of the clock', () => {
    const all = '412 people will be told now, 1 hour before, at the start and at the end.';
    const twice = '412 people will be told now, at the start and at the end.';
    expect(describeAhead(120)).toBe(all);
    expect(describeAhead(119)).toBe(twice);
    expect(describeAhead(40)).toBe(twice);
    const silent = { isTelling: false };
    expect(describeAhead(61, silent)).toContain('told 1 hour before, at the start');
    expect(describeAhead(50, silent)).toContain('told now, at the start');
    expect(describeAhead(40, silent)).toContain('told at the start and at the end.');
    expect(describeAhead(-5)).toBe('412 people will be told now and at the end.');
    const nothing = { isReminding: false, isTellingStart: false, isTellingEnd: false };
    expect(describeAhead(120, { isTelling: false, telling: nothing })).toBe('Nobody will be told.');
  });
});

describe('telling people of planned downtime (F50, task 1796)', () => {
  it('shows who is told and when before the press, and tells them', async () => {
    const fresh = await screens.open('/downtime/new');
    expect(readMain(fresh)).toContain('Tick a component to see how many people will be told.');
    const part = await findComponentId(screens, 'Payments API');
    const values = { part, startDate: '10 Jan 2027', startTime: '22:00' };
    const held = await screens.submit(fresh, newDowntimeMarker, values);
    const html = readMain(await held.text());
    expect(html).toContain(
      '412 people will be told now, 1 hour before, at the start and at the end.',
    );
    expect(html).toContain('Now It goes on the page 412 people are told');
    expect(html).toContain('21:00 412 people are reminded');

    const answer = await sendDowntime(screens, {});
    expect(readMain(await screens.follow(answer))).toContain(
      'Scheduled. It is on the page in about a minute. 412 people are being told.',
    );
    await release(screens);
    expect(await countRecipients(screens)).toBe(412);
  });

  it('keeps each switch, and tells nobody of what is off', async () => {
    const part = await findComponentId(screens, 'Payments API');
    const answer = await submitWithout(
      screens,
      await screens.open('/downtime/new'),
      newDowntimeMarker,
      { name: 'Upgrade', part, off: 'isTelling isReminding isTellingEnd' },
    );
    const address = answer.headers.get('Location') ?? '';
    const { steps, updates } = await readDowntimeAt(screens, address);
    expect(steps.telling).toEqual({
      ...{ isReminding: false, isTellingStart: true, isTellingEnd: false },
    });
    expect(updates[0]?.isTellingWanted).toBe(false);
    expect(readMain(await screens.follow(answer))).toContain('Nobody is told.');

    const html = await screens.open(`${address.split('?')[0] ?? ''}?edit=details`);
    expect(readMain(html)).toContain('412 people will be told of a new message and at the start.');
    await screens.submit(html, changeMarker, { isReminding: 'on', name: 'Other' });
    const changed = await readDowntimeAt(screens, address);
    expect(changed.steps.telling.isReminding).toBe(true);
    expect(changed.updates).toHaveLength(1);
  });

  it('says on each button of one press whom it tells, and tells them', async () => {
    const address = await planDowntime(screens);
    const planned = await screens.open(address);
    expect(readMain(planned)).toContain('"Start now" tells 412 people.');
    expect(readMain(planned)).toContain('412 people get an email that says so.');
    expect(readMain(planned)).toContain('Cancel it and email 412 people');

    expect(readMain(await tap(address, 'start'))).toContain('412 people are being told.');
    expect(readMain(await screens.open(address))).toContain('Each press tells 412 people.');
    screens.wait(1);
    await tap(address, 'extend:');
    const { updates } = await readDowntimeAt(screens, address);
    expect(updates.at(-1)?.body).toBe(
      'This takes longer than planned. It is now planned to end on 10 January 2027, 23:30 GMT.',
    );
    expect(await isNewestTold(address)).toBe(true);
    screens.wait(1);
    await tap(address, 'finish');
    expect(await isNewestTold(address)).toBe(true);
    await release(screens);
    expect(new Set((await readRecipients(screens)).map((line) => line.split(' ')[1])).size).toBe(
      412,
    );
  });

  it('tells nobody of the end of what nobody heard of', async () => {
    const address = await planDowntime(screens, { isTellingWanted: false });
    const html = readMain(await screens.open(address));
    expect(html).not.toContain('get an email');
    expect(html).toContain('Cancel it');
    await tap(address, 'cancel');
    expect(await isNewestTold(address)).toBe(false);
  });

  it('gives more time without a word to readers while nobody can be told', async () => {
    const silent = await planDowntime(screens, { isTellingWanted: false });
    await tap(silent, 'start');
    const { updates } = await readDowntimeAt(screens, silent);
    expect(updates).toHaveLength(2);
  });

  it('shows what became of telling people', async () => {
    const address = await planDowntime(screens);
    await release(screens);
    const html = readMain(await screens.open(address));
    expect(html).toContain('Status updates by email Scheduled 412 waiting. 14:12');
  });
});
