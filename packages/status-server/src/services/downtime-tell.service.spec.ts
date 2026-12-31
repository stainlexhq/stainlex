import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { countPeople, describeDowntimeTold, findDowntimeNews } from '../browser/tell-text.js';
import type { IDowntimeSpread, IDowntimeTellPlan } from '../interfaces/i-downtime-telling.js';
import type { ITellAudience } from '../interfaces/i-tell-audience.js';
import {
  changeMarker,
  findComponentId,
  hourMs,
  newDowntimeMarker,
  planDowntime,
  readDowntimeAt,
  sendDowntime,
} from '../test-support/downtime-screens.spec-support.js';
import { fillForm, type IncidentScreens } from '../test-support/incident-screens.spec-support.js';
import {
  addPeople,
  countRecipients,
  openTellingScreens,
  readMain,
  readRecipients,
  release,
  signUpOptions,
  submitWithout,
} from '../test-support/telling-screens.spec-support.js';
import { passMailTest } from '../test-support/subscriber-world.spec-support.js';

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
        hasNews: false,
        newsMs: null,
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
    const edited = { isNew: false, newsMs: -600 * minuteMs };
    expect(describeAhead(90, edited)).toContain('of a new message, 1 hour before, at the start');
    expect(describeAhead(90, { ...edited, hasNews: true })).not.toContain('1 hour before');
    expect(describeAhead(120, { ...edited, hasNews: true })).toContain('1 hour before');
    expect(describeAhead(110, { ...edited, newsMs: -10 * minuteMs })).toContain('1 hour before');
    expect(describeAhead(110, { ...edited, newsMs: -9 * minuteMs })).not.toContain('1 hour before');
    const joining = { ...edited, isJoining: true, hasNews: true, laterCount: 413 };
    expect(describeAhead(120, joining)).toBe(
      '412 people will be told now. 413 people will be told 1 hour before, at the start and at the end.',
    );
    expect(describeAhead(90, joining)).not.toContain('1 hour before');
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

  it('tells nobody now when the form was opened before a test email passed', async () => {
    const untested = await openTellingScreens(false);
    try {
      await addPeople(untested, 'whole', 5);
      const html = await untested.open('/downtime/new');
      const { email } = signUpOptions;
      if (email === undefined) throw new Error('no email');
      await passMailTest(untested.access.server.store, email);
      const part = await findComponentId(untested, 'Payments API');

      const sent = await untested.submit(html, newDowntimeMarker, { name: 'Upgrade', part });

      expect(readMain(await untested.follow(sent))).toContain('Nobody is told.');
      await release(untested);
      expect(await countRecipients(untested)).toBe(0);
    } finally {
      await untested.close();
    }
  });

  it('promises no reminder that the clock skips after a new message or a recent one', async () => {
    const startMs = screens.access.clock.now().getTime() + 90 * minuteMs;
    const window = { scheduledFor: startMs, scheduledUntil: startMs + hourMs };
    const address = await planDowntime(screens, { ...window, isTellingWanted: false });
    const html = await screens.open(`${address}?edit=details`);
    expect(readMain(html)).toContain('told of a new message, 1 hour before, at the start');
    const held = await screens.submit(html, changeMarker, { message: 'It is later.', name: '' });
    expect(held.status).toBe(422);
    const again = await held.text();
    expect(readMain(again)).toContain('told of a new message, at the start and at the end.');

    await screens.submit(again, changeMarker, { name: 'Upgrade' });
    const saved = readMain(await screens.open(address));
    expect(saved).toContain('Subscribers are told.');
    expect(saved).not.toContain('are reminded');
    expect(readMain(await screens.open(`${address}?edit=details`))).not.toContain('1 hour before,');
  });

  it('says of a component that joins or leaves exactly whom the press tells', async () => {
    await addPeople(screens, 'hooks', 1, 'Webhooks');
    const address = await planDowntime(screens);
    await release(screens);
    screens.wait(1);
    const [api, hooks] = [
      await findComponentId(screens, 'Payments API'),
      await findComponentId(screens, 'Webhooks'),
    ];
    const html = await screens.open(`${address}?edit=details`);
    const { path, form } = fillForm(html, changeMarker, {});
    form.append('part', hooks);
    const joined = await screens.send(path, form);
    expect(readMain(await screens.follow(joined))).toContain('Saved. It is on the page');
    expect(readMain(await screens.follow(joined))).toContain('1 person is being told.');
    await release(screens);
    expect(await countRecipients(screens)).toBe(413);

    screens.wait(1);
    const next = fillForm(await screens.open(`${address}?edit=details`), changeMarker, {});
    next.form.delete('part', api);
    next.form.set('message', 'Only the webhooks.');
    next.form.set('name', '');
    const held = await (await screens.send(next.path, next.form)).text();
    expect(readMain(held)).toContain('413 people will be told of a new message');
    const sent = await screens.submit(held, changeMarker, { name: 'Upgrade' });
    expect(readMain(await screens.follow(sent))).toContain('413 people are being told.');
  });

  it('says in the form, of a component that joins without a new message, whom the press tells', async () => {
    await addPeople(screens, 'hooks', 1, 'Webhooks');
    const hooks = await findComponentId(screens, 'Webhooks');
    const later = '1 hour before, at the start and at the end.';
    /** Adds the component; the form comes back for want of a title, and is then sent. */
    const join = async (address: string): Promise<readonly [string, string]> => {
      const { path, form } = fillForm(
        await screens.open(`${address}?edit=details`),
        changeMarker,
        {},
      );
      form.append('part', hooks);
      form.set('name', '');
      const held = await (await screens.send(path, form)).text();
      const sent = await screens.submit(held, changeMarker, { name: 'Upgrade' });
      return [readMain(held), readMain(await screens.follow(sent))];
    };

    // People have had the message: only who was not told yet gets it.
    const told = await planDowntime(screens);
    await release(screens);
    screens.wait(1);
    const [toldForm, toldAnswer] = await join(told);
    expect(toldForm).toContain(`1 person will be told now. 413 people will be told ${later}`);
    expect(toldForm).not.toContain('of a new message,');
    expect(toldAnswer).toContain('1 person is being told.');

    // The message still waits, and goes to everybody at once.
    const [waitingForm, waitingAnswer] = await join(await planDowntime(screens));
    expect(waitingForm).toContain(`413 people will be told now, ${later}`);
    expect(waitingAnswer).toContain('413 people are being told.');

    // Nobody was to hear of it so far, so nobody does now.
    const silent = await planDowntime(screens, { isTellingWanted: false });
    const [silentForm, silentAnswer] = await join(silent);
    expect(silentForm).toContain(` 413 people will be told ${later}`);
    expect(silentForm).not.toContain('told now');
    expect(silentAnswer).not.toContain('being told');
  });

  it('gives the script what it needs to count, for a component that joins, whom the server counts', async () => {
    await addPeople(screens, 'hooks', 3, 'Webhooks');
    await addPeople(screens, 'both', 5, 'Payments API', 'Webhooks');
    const [api, hooks] = [
      await findComponentId(screens, 'Payments API'),
      await findComponentId(screens, 'Webhooks'),
    ];
    const readData = (html: string, name: string): string =>
      (new RegExp(`data-${name}="([^"]*)"`).exec(html)?.[1] ?? 'null').replaceAll('&quot;', '"');
    const count = async (address: string): Promise<number | null> => {
      const html = await screens.open(`${address}?edit=details`);
      const audience = JSON.parse(readData(html, 'audience')) as ITellAudience;
      const spread = JSON.parse(readData(html, 'spread')) as IDowntimeSpread | null;
      const news = findDowntimeNews(
        { message: '', componentIds: [api, hooks] },
        { message: '', componentIds: [api] },
        spread,
      );
      return countPeople(audience, news.componentIds, news.toldComponentIds);
    };
    const told = await planDowntime(screens);
    expect(await count(told)).toBe(420);
    await release(screens);
    expect(await count(told)).toBe(3);
    expect(await count(await planDowntime(screens, { isTellingWanted: false }))).toBe(0);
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
