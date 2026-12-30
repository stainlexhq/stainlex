import {
  ComponentStatus,
  type IIncident,
  type IIncidentListEntry,
  IncidentState,
} from '@stainlex/status';
import {
  FeedRecorder,
  type IRecordedFeed,
  recordedFeeds,
  recordingStartMs,
  type RunLetter,
} from '@stainlex/status/test-support/recorded-feeds';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { feedAdminUrl, FeedWorld } from '../test-support/feed-world.spec-support.js';

const minuteMs = 60_000;
const { draft, investigating, identified, resolved } = IncidentState;

/** An outage that is confirmed, and then so many good minutes that the next one is another incident. */
const outageAndPause = `${'f'.repeat(4)}${'p'.repeat(41)}`;

/** @returns the instant of a minute of the recordings. */
const at = (minute: number): number => recordingStartMs + minute * minuteMs;

let world: FeedWorld;
beforeEach(async () => {
  world = await FeedWorld.open();
});
afterEach(async () => {
  await world.close();
});

/** Switches a component to automatic, or back. */
async function setAutomatic(isAutomatic = true, name = 'Payments API'): Promise<void> {
  const { content } = world.screens;
  const { id } = await world.screens.find(name);
  await content.components.change(world.screens.asMember('owner'), id, { isAutomatic });
}

/** @returns every incident, drafts included, the one that began first first. */
async function listAll(): Promise<IIncidentListEntry[]> {
  const states = Object.values(IncidentState);
  return (await world.screens.content.incidents.list('page', { states, limit: 50 })).reverse();
}

/** @returns the only incident there is. */
async function readOnly(): Promise<IIncident> {
  const [entry, ...others] = await listAll();
  expect(others).toEqual([]);
  const incident = await world.screens.content.incidents.read('page', entry?.id ?? '');
  if (incident === null) throw new Error('there is no incident');
  return incident;
}

/** Writes an update as a person does. */
async function post(id: string, state: IncidentState): Promise<void> {
  const { content } = world.screens;
  const update = { state, message: 'A person wrote this.' };
  await content.incidents.update(world.screens.asMember('owner'), id, update);
}

/** Records the check `payments`, a run a minute from a minute on. */
function recordRuns(letters: string, from = 0): IRecordedFeed[] {
  return new FeedRecorder()
    .runEach(at(from), letters)
    .map((feed, place) => ({ minute: from + place, feed }));
}

/** Records two checks together, a run a minute, and lets `web` watch another component. */
async function recordWithWebhooks(payments: string, web: string): Promise<IRecordedFeed[]> {
  const { content } = world.screens;
  const { id } = await world.screens.find('Webhooks');
  const checks = [{ checkName: 'web', fixedStatus: null }];
  await content.componentChecks.setChecks(world.screens.asMember('owner'), id, checks);
  const recorder = new FeedRecorder();
  return [...payments].map((letter, minute) => ({
    minute,
    feed: recorder.run(at(minute), {
      payments: letter as RunLetter,
      web: web[minute] as RunLetter,
    }),
  }));
}

describe('a component on automatic (F50, task 1765)', () => {
  it('publishes and resolves by itself', async () => {
    await setAutomatic();
    await world.play(recordedFeeds.outage, 5, 14);

    const incident = await readOnly();
    expect(incident).toMatchObject({
      ...{ state: investigating, name: 'Problem with Payments API', startedAt: at(10) },
      ...{ origin: 'monitor', isAutomatic: true },
      components: [{ status: ComponentStatus.majorOutage }],
    });
    expect(incident.publishedAt).toBeLessThan(at(15));
    expect(incident.updates).toMatchObject([
      { isPublic: true, body: 'We are looking into a problem with Payments API.' },
    ]);
    const { shownStatus } = await world.screens.find('Payments API');
    expect(shownStatus).toBe(ComponentStatus.majorOutage);
    const [opened = '', ...others] = world.takeMessages();
    expect(others).toEqual([]);
    expect(opened).toContain('Published by itself: Problem with Payments API');
    expect(opened).toContain('the check payments has failed since 2026-12-29 10:10 UTC');
    expect(opened).toContain(`${feedAdminUrl}/incidents/${incident.id}`);

    await world.play(recordedFeeds.outage, 15, 34);
    expect((await readOnly()).state).toBe(investigating);
    expect(world.takeMessages()).toEqual([]);

    await world.play(recordedFeeds.outage, 35, 44);
    const { state, updates } = await readOnly();
    expect(state).toBe(resolved);
    expect(updates).toHaveLength(2);
    expect(updates.at(-1)?.body).toBe(
      'This is resolved. There has been no problem with Payments API since 10:30.',
    );
    const after = await world.screens.find('Payments API');
    expect(after.shownStatus).toBe(ComponentStatus.operational);
    const messages = world.takeMessages();
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('Resolved by itself: Problem with Payments API');
  });

  it('makes one incident from two hours in which a check fails and works every three minutes', async () => {
    await setAutomatic();

    await world.play(recordRuns(`${'p'.repeat(10)}${'fffppp'.repeat(20)}`), 5, 129);

    const { state, startedAt, updates } = await readOnly();
    expect([state, startedAt]).toEqual([investigating, at(10)]);
    expect(updates).toHaveLength(1);
    expect(world.takeMessages()).toHaveLength(1);
  });

  it('changes nothing after a person has added an update', async () => {
    await setAutomatic();
    await world.play(recordedFeeds.outage, 5, 14);
    const { id, state } = await readOnly();
    expect(state).toBe(investigating);
    await post(id, identified);
    world.takeMessages();
    const before = await readOnly();

    await world.play(recordedFeeds.outage, 15, 44);

    expect(await readOnly()).toEqual(before);
    expect(before).toMatchObject({ state: identified, isAutomatic: false });
    // The person hears that it seems to be over, and decides.
    const messages = world.takeMessages();
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('All checks pass: Problem with Payments API');
  });

  it('goes back to drafts after three in a day and says why', async () => {
    await setAutomatic();
    const recording = recordRuns(`pp${outageAndPause.repeat(4)}`);
    await world.play(recording, 0, 136);
    expect((await listAll()).map(({ state }) => state)).toEqual([resolved, resolved, resolved]);
    world.takeMessages();

    await world.play(recording, 137, 141);

    expect((await listAll()).map(({ state }) => state)).toEqual([
      ...[resolved, resolved, resolved, draft],
    ]);
    const messages = world.takeMessages();
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('A draft waits for you: Problem with Payments API');
    expect(messages[0]).toContain(
      'Payments API has had 3 incidents published by themselves today, so this one waits for you.',
    );

    // It goes on by itself after midnight, and leaves the draft of the day before to the team.
    await world.play(recording, 142, 152);
    const nextDay = 15 * 60;
    await world.play(recordRuns('ppppppppffff', nextDay), nextDay, nextDay + 11);
    expect((await listAll()).at(-1)).toMatchObject({ state: investigating });
  }, 60_000);

  it('waits for the catch-up', async () => {
    await setAutomatic();
    world.gate.isOpen = false;
    await world.play(recordedFeeds.outage, 5, 14);

    expect(await readOnly()).toMatchObject({ state: draft, publishedAt: null });
    const messages = world.takeMessages();
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('It is published by itself once the changes are read');

    world.gate.isOpen = true;
    await world.play(recordedFeeds.outage, 15, 15);
    const { id, ...published } = await readOnly();
    expect(published).toMatchObject({
      ...{ state: investigating, startedAt: at(10), isAutomatic: true },
    });
    expect(world.takeMessages()[0]).toContain('Published by itself: Problem with Payments API');

    // Resolving is public too.
    world.gate.isOpen = false;
    await world.play(recordedFeeds.outage, 16, 40);
    expect((await readOnly()).state).toBe(investigating);
    world.gate.isOpen = true;
    await world.play(recordedFeeds.outage, 41, 41);
    expect(await readOnly()).toMatchObject({ id, state: resolved });
  });

  it('withdraws what recovered before the catch-up', async () => {
    await setAutomatic();
    world.gate.isOpen = false;
    await world.play(recordedFeeds.outage, 5, 34);
    world.gate.isOpen = true;
    // The checks pass again, but not for long enough: nothing is published over that.
    await world.play(recordedFeeds.outage, 35, 36);

    expect(await readOnly()).toMatchObject({ state: 'withdrawn', publishedAt: null });
  });

  it('resolves nothing after one good run from a quiet feed', async () => {
    await setAutomatic();
    await world.play(recordedFeeds.quietAndBack, 5, 50);
    expect((await world.readSignal())?.state).toBe('clearing');
    expect((await readOnly()).state).toBe(investigating);

    await world.play(recordedFeeds.quietAndBack, 51, 55);
    expect((await readOnly()).state).toBe(resolved);
  });

  it('opens the same incident again when it fails within half an hour', async () => {
    await setAutomatic();
    const recording = recordRuns(`pp${'f'.repeat(6)}${'p'.repeat(12)}${'f'.repeat(6)}`);
    await world.play(recording, 0, 19);
    expect((await readOnly()).state).toBe(resolved);
    world.takeMessages();

    await world.play(recording, 20, 25);

    const { state, startedAt, updates } = await readOnly();
    expect([state, startedAt]).toEqual([investigating, at(2)]);
    expect(updates).toHaveLength(3);
    expect(updates.at(-1)?.body).toBe(
      'The problem with Payments API is back. We are looking into it.',
    );
    const messages = world.takeMessages();
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('Opened again by itself: Problem with Payments API');
  });

  it('makes one incident from failures that are confirmed together', async () => {
    await setAutomatic();
    await setAutomatic(true, 'Webhooks');
    const letters = `pp${'f'.repeat(8)}`;
    await world.play(await recordWithWebhooks(letters, letters), 0, 8);

    const { name, components } = await readOnly();
    expect(name).toBe('Problem with Payments API and Webhooks');
    expect(components).toHaveLength(2);
  });

  it('keeps a component that asks first out of what is public', async () => {
    await setAutomatic();
    const letters = `pp${'f'.repeat(8)}`;
    await world.play(await recordWithWebhooks(letters, letters), 0, 8);

    expect((await listAll()).map(({ name, state }) => [name, state]).sort()).toEqual([
      ['Problem with Payments API', investigating],
      ['Problem with Webhooks', draft],
    ]);
  });

  it('leaves a draft that waits already when a component is switched to automatic', async () => {
    await world.play(recordedFeeds.outage, 5, 14);
    await setAutomatic();
    await world.play(recordedFeeds.outage, 15, 20);

    expect(await readOnly()).toMatchObject({ state: draft, publishedAt: null });
  });

  it('resolves nothing by itself once the component is switched back', async () => {
    await setAutomatic();
    await world.play(recordedFeeds.outage, 5, 14);
    await setAutomatic(false);
    world.takeMessages();

    await world.play(recordedFeeds.outage, 15, 44);

    expect((await readOnly()).state).toBe(investigating);
    expect(world.takeMessages().join()).toContain('All checks pass');
  });

  it('comes to the same incident when minutes are missed', async () => {
    await setAutomatic();
    for (const { feed, minute } of recordedFeeds.outage) {
      await world.put(feed);
      if (minute % 6 === 1) await world.tickAt(minute);
    }

    expect(await readOnly()).toMatchObject({ state: resolved, startedAt: at(10) });
  });
});

describe('the switch of a component (F50, task 1765)', () => {
  /** Opens the screen of the component that a check watches. */
  async function openScreen(role?: string): Promise<string> {
    const { id } = await world.screens.find('Payments API');
    return world.screens.openScreen(`/components/${id}`, role);
  }

  const switchForm = 'name="action" value="automatic"';

  it('is off at first, and an editor switches it on and off', async () => {
    const html = await openScreen();
    expect(html).toContain('<input type="checkbox" name="isAutomatic">Publish without asking');
    expect(html).toContain('goes on the public page before anybody has read it');

    const answer = await world.screens.submit(html, switchForm, { isAutomatic: 'on' });
    const after = await world.screens.follow(answer);
    expect(after).toContain('It publishes without asking.');
    expect(after).toContain('name="isAutomatic" checked>');
    expect((await world.screens.find('Payments API')).isAutomatic).toBe(true);

    const off = await world.screens.submit(after, switchForm, { isAutomatic: null });
    expect(await world.screens.follow(off)).toContain('It asks first.');
    expect((await world.screens.find('Payments API')).isAutomatic).toBe(false);
  });

  it('is only told to a viewer, who cannot press it', async () => {
    const html = await openScreen('viewer');
    expect(html).not.toContain('name="isAutomatic"');
    expect(html).toContain('A failure prepares a draft.');
    const { id } = await world.screens.find('Payments API');

    const form = new URLSearchParams({ action: 'automatic', isAutomatic: 'on' });
    const answer = await world.screens.send(`/components/${id}`, form, 'viewer');

    expect(answer.status).toBe(403);
    expect((await world.screens.find('Payments API')).isAutomatic).toBe(false);
  });

  it('is asked again when somebody else changed the component meanwhile', async () => {
    const html = await openScreen();
    const { id } = await world.screens.find('Payments API');
    const { content } = world.screens;
    await content.components.change(world.screens.asMember('owner'), id, { name: 'Payments' });

    const answer = await world.screens.submit(html, switchForm, { isAutomatic: 'on' });

    expect(answer.status).toBe(409);
    const text = await answer.text();
    expect(text).toContain('This is not saved.');
    expect(text).toContain('name="isAutomatic" checked>');
    expect((await world.screens.find('Payments')).isAutomatic).toBe(false);
  });
});

describe('failing checks on the screens (F50, task 1765)', () => {
  it('says on Home that checks are failing while the page does not', async () => {
    await world.watch(
      ['payments', 'refunds', 'login'].map((checkName) => ({ checkName, fixedStatus: null })),
    );
    const recorder = new FeedRecorder();
    for (let minute = 0; minute < 6; minute += 1) {
      const payments = minute < 2 ? 'p' : 'f';
      await world.put(recorder.run(at(minute), { payments, refunds: 'p', login: 'p' }));
      await world.tickAt(minute);
    }

    const html = await world.screens.openScreen('/');
    expect(html).toContain(
      '1 of 3 checks has failed since 10:02. The page still says Operational.',
    );
    expect(html).toMatch(/state-partial">.*?Checks are failing<\/span>/);

    // Once readers see the incident, its own line says it.
    const { id } = await readOnly();
    await post(id, investigating);
    expect(await world.screens.openScreen('/')).not.toContain('Checks are failing');
  });
});
