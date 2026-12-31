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
const { draft, withdrawn, dismissed, investigating, resolved } = IncidentState;

/** What stands in the form of a draft alone. */
const draftForm = 'name="action" value="publish">';

/** What stands in the form of an update alone. */
const updateForm = 'name="action" value="update"';

/** @returns the instant of a minute of the recordings. */
const at = (minute: number): number => recordingStartMs + minute * minuteMs;

let world: FeedWorld;
beforeEach(async () => {
  world = await FeedWorld.open();
});
afterEach(async () => {
  await world.close();
});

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

/** Changes the state of an incident as a person does. */
async function decide(id: string, state: IncidentState): Promise<void> {
  const { content } = world.screens;
  const message = 'A person wrote this.';
  await content.incidents.update(world.screens.asMember('owner'), id, { state, message });
}

/** Records the check `payments`, a run a minute from minute 0. */
function recordRuns(letters: string): IRecordedFeed[] {
  return new FeedRecorder().runEach(at(0), letters).map((feed, minute) => ({ minute, feed }));
}

/** Records two checks together, a run a minute from minute 0. */
function recordBoth(payments: string, web: string): IRecordedFeed[] {
  const recorder = new FeedRecorder();
  return [...payments].map((letter, minute) => ({
    minute,
    feed: recorder.run(at(minute), {
      payments: letter as RunLetter,
      web: web[minute] as RunLetter,
    }),
  }));
}

/** Lets the check `web` watch another component. */
async function watchWebhooks(): Promise<void> {
  const { content } = world.screens;
  const { id } = await world.screens.find('Webhooks');
  const checks = [{ checkName: 'web', fixedStatus: null }];
  await content.componentChecks.setChecks(world.screens.asMember('owner'), id, checks);
}

/** Plans downtime of the component from one minute to another. */
async function planDowntime(from: number, to: number): Promise<string> {
  const { id } = await world.screens.find('Payments API');
  const { target } = await world.screens.content.downtimes.open(world.screens.asMember('owner'), {
    ...{ name: 'Database upgrade', message: 'Planned.', componentIds: [id] },
    ...{ scheduledFor: at(from), scheduledUntil: at(to) },
  });
  return target.id;
}

describe('drafts from the monitor (F50, task 1764)', () => {
  it('has a draft and an alert within five minutes and nothing public', async () => {
    await world.play(recordedFeeds.outage, 5, 14);

    const incident = await readOnly();
    expect(incident).toMatchObject({
      ...{ state: draft, name: 'Problem with Payments API', publishedAt: null, startedAt: at(10) },
      ...{ origin: 'monitor', isAutomatic: true },
      components: [{ status: ComponentStatus.majorOutage }],
    });
    expect(incident.createdAt - at(10)).toBeLessThan(5 * minuteMs);
    expect(incident.updates.some(({ isPublic }) => isPublic)).toBe(false);
    expect((await world.screens.find('Payments API')).shownStatus).toBe(
      ComponentStatus.operational,
    );
    const messages = world.takeMessages();
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('A draft waits for you: Problem with Payments API');
    expect(messages[0]).toContain('the check payments has failed since 2026-12-29 10:10 UTC');
    expect(messages[0]).toContain(`${feedAdminUrl}/incidents/${incident.id}`);
  });

  it('publishes with the time of the first failure', async () => {
    await world.play(recordedFeeds.outage, 5, 15);
    const { id } = await readOnly();
    const html = await world.screens.openScreen(`/incidents/${id}`);
    expect(html).toContain('We are looking into a problem with Payments API.');

    const answer = await world.screens.submit(html, draftForm, { action: 'publish' });

    expect(answer.status).toBe(303);
    const incident = await readOnly();
    expect(incident).toMatchObject({ state: investigating, startedAt: at(10), isAutomatic: false });
    expect(incident.updates.at(-1)).toMatchObject({
      ...{ isPublic: true, body: 'We are looking into a problem with Payments API.' },
    });
    const { shownStatus } = await world.screens.find('Payments API');
    expect(shownStatus).toBe(ComponentStatus.majorOutage);
    // The team decided, so nothing is repeated.
    world.takeMessages();
    await world.play(recordedFeeds.outage, 16, 28);
    expect(world.takeMessages()).toEqual([]);
  });

  it('makes one draft from two hours of flapping', async () => {
    await world.play(recordedFeeds.everyOtherRun, 5, 129);

    const { state, startedAt, components } = await readOnly();
    expect([state, startedAt]).toEqual([draft, at(10)]);
    expect(components.map(({ status }) => status)).toEqual([ComponentStatus.partialOutage]);
    // At once, and after 10, 30 and 60 minutes.
    expect(world.takeMessages()).toHaveLength(4);
  });

  it.each([
    ['fails for three minutes and works for three', 'fffppp', 20],
    ['fails once every three minutes', 'fpp', 40],
  ])('makes one draft from two hours in which a check %s', async (_name, beat, count) => {
    const recording = recordRuns(`${'p'.repeat(10)}${beat.repeat(count)}`);

    await world.play(recording, 5, 129);

    expect(await readOnly()).toMatchObject({ state: draft, startedAt: at(10) });
    // At once, and after 10, 30 and 60 minutes.
    expect(world.takeMessages()).toHaveLength(4);
  });

  it('opens a draft five minutes after maintenance that did not help', async () => {
    await planDowntime(5, 35);
    await world.play(recordedFeeds.outlastsMaintenance, 1, 39);
    expect(await listAll()).toEqual([]);

    await world.play(recordedFeeds.outlastsMaintenance, 40, 40);

    expect(await readOnly()).toMatchObject({ state: draft, startedAt: at(35) });
  });

  it('opens nothing again for a failure a person dismissed', async () => {
    const letters = `pppp${'f'.repeat(12)}pff${'p'.repeat(8)}${'f'.repeat(4)}`;
    const recording = recordRuns(letters);
    await world.play(recording, 0, 8);
    const { id } = await readOnly();
    await decide(id, dismissed);

    // It goes on, passes once, fails again, and is over.
    await world.play(recording, 9, 26);
    expect(await listAll()).toMatchObject([{ id, state: dismissed }]);

    await world.play(recording, 27, 30);
    expect(await listAll()).toMatchObject([
      { id, state: dismissed },
      { state: draft, startedAt: at(27) },
    ]);
  });

  it('withdraws a draft that recovered and offers it as a past incident', async () => {
    await world.play(recordedFeeds.outage, 5, 34);
    world.takeMessages();
    expect((await readOnly()).state).toBe(draft);

    await world.play(recordedFeeds.outage, 35, 36);

    const { id, state, resolvedAt } = await readOnly();
    expect([state, resolvedAt]).toEqual([withdrawn, at(30)]);
    const messages = world.takeMessages();
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('Recovered before it was published: Problem with Payments API');
    expect(messages[0]).toContain('It failed from 2026-12-29 10:10 UTC to 2026-12-29 10:30 UTC.');

    const html = await world.screens.openScreen(`/incidents/${id}`);
    expect(html).toContain('Publish as a past incident');
    await world.screens.submit(html, draftForm, { action: 'publish' });
    expect(await readOnly()).toMatchObject({
      ...{ state: resolved, startedAt: at(10), resolvedAt: at(30), isBackfilled: true },
    });
  });

  it('leaves a draft as it is while the monitor is silent, and closes nothing after one good run', async () => {
    await world.play(recordedFeeds.quietAndBack, 5, 50);
    expect((await world.readSignal())?.state).toBe('clearing');
    expect((await readOnly()).state).toBe(draft);

    await world.play(recordedFeeds.quietAndBack, 51, 55);
    expect(await readOnly()).toMatchObject({ state: withdrawn, startedAt: at(10) });
  });

  it('joins failures within ten minutes', async () => {
    await watchWebhooks();
    const recording = recordBoth(
      `pp${'f'.repeat(40)}`,
      `${'p'.repeat(11)}${'f'.repeat(15)}${'p'.repeat(16)}`,
    );
    await world.play(recording, 0, 12);
    expect((await readOnly()).name).toBe('Problem with Payments API');

    await world.play(recording, 13, 25);
    const { components, startedAt, updates } = await readOnly();
    expect(components).toHaveLength(2);
    expect(startedAt).toBe(at(2));
    expect(updates.at(-1)?.body).toBe(
      'We are looking into a problem with Payments API and Webhooks.',
    );

    // One works again and the other does not: the draft says so, and stays.
    await world.play(recording, 26, 34);
    const { name, state, components: later } = await readOnly();
    expect([name, state]).toEqual(['Problem with Payments API', draft]);
    expect(later.map(({ status }) => status).sort()).toEqual(['major_outage', 'operational']);
  });

  it('makes a draft of its own from a failure that begins later', async () => {
    await watchWebhooks();
    await world.play(recordBoth(`pp${'f'.repeat(20)}`, `${'p'.repeat(13)}${'f'.repeat(9)}`), 0, 20);

    expect((await listAll()).map(({ name, startedAt }) => [name, startedAt])).toEqual([
      ['Problem with Payments API', at(2)],
      ['Problem with Webhooks', at(13)],
    ]);
  });

  it('never publishes from the link alone', async () => {
    await world.play(recordedFeeds.outage, 5, 13);
    const { id } = await readOnly();
    const path = `/incidents/${id}`;

    const { access } = world.screens;
    const send = await access.openAdmin();
    const answer = await send({ path });
    expect(answer.status).toBe(401);
    // After the sign-in it goes on to the draft.
    expect(await answer.text()).toContain(`name="returnTo" value="${path}"`);
    for (const query of ['', '?action=publish', '?edit=draft', '?done=published']) {
      expect((await world.screens.request(`${path}${query}`)).status).toBe(200);
    }

    expect(await readOnly()).toMatchObject({ state: draft, publishedAt: null });
  });

  it('names no check and no error text', async () => {
    await world.play(recordedFeeds.outage, 5, 13);

    const { name, updates } = await readOnly();
    const said = JSON.stringify([name, updates.map(({ body }) => body)]);
    expect(said).not.toMatch(/payments\b|GET|status equals|example\.com|https?:/);
    expect(said).toContain('Payments API');
  });

  it('repeats the alert after 10, 30 and 60 minutes, once each, restarts included', async () => {
    const heard: number[] = [];
    const recording = recordRuns(`${'p'.repeat(10)}${'f'.repeat(130)}`);
    for (let minute = 5; minute < 140; minute += 1) {
      // Each tick is a server that has just started.
      await world.play(recording, minute, minute);
      await world.tickAt(minute);
      const messages = world.takeMessages();
      heard.push(...messages.map(() => minute));
      expect(messages.every((text) => text.includes('waits for you: Problem with'))).toBe(true);
    }

    // The draft is there at minute 12.
    expect(heard).toEqual([12, 22, 42, 72]);
    expect(world.takeMessages()).toEqual([]);
  });

  it('tells again what no channel took', async () => {
    world.httpRequester.status = 500;
    await world.play(recordedFeeds.outage, 5, 13);
    world.takeMessages();
    world.httpRequester.status = 200;

    await world.play(recordedFeeds.outage, 14, 14);

    expect(world.takeMessages().filter((text) => text.includes('A draft waits'))).toHaveLength(1);
  });

  it('suggests once to resolve what a person published, and resolves nothing', async () => {
    await world.play(recordedFeeds.outage, 5, 15);
    const { id } = await readOnly();
    await decide(id, investigating);
    world.takeMessages();

    await world.play(recordedFeeds.outage, 16, 44);

    expect((await readOnly()).state).toBe(investigating);
    const messages = world.takeMessages();
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('All checks pass: Problem with Payments API');
    expect(messages[0]).toContain('They have passed since 2026-12-29 10:30 UTC.');

    const html = await world.screens.openScreen(`/incidents/${id}`);
    expect(html).toContain('All checks have passed since 10:30.');
    expect(html).toContain(
      'This is resolved. There has been no problem with Payments API since 10:30.',
    );
    const answer = await world.screens.submit(html, 'name="message" value="This is resolved.', {});
    expect(answer.headers.get('Location')).toBe(`/incidents/${id}?done=resolved`);
    expect(await readOnly()).toMatchObject({ state: resolved });
  });

  it('warns whoever resolves over failing checks, and takes that as waving the failure away', async () => {
    await world.play(recordedFeeds.outage, 5, 15);
    const { id } = await readOnly();
    await decide(id, investigating);
    const html = await world.screens.openScreen(`/incidents/${id}`);
    expect(html).toMatch(
      /message-ask when-resolved" role="status"><svg.*?<b>The checks of Payments API still fail\.<\/b>/,
    );
    const values = { state: 'resolved', message: 'Over.' };
    await world.screens.submit(html, updateForm, values);

    await world.play(recordedFeeds.outage, 16, 40);
    expect(await listAll()).toMatchObject([{ id, state: resolved }]);
  });

  it('takes a dismissal back when the draft is published after all', async () => {
    const recording = recordRuns(`pp${'f'.repeat(20)}`);
    await world.play(recording, 0, 6);
    const { id } = await readOnly();
    await decide(id, dismissed);
    await decide(id, investigating);
    await world.screens.content.incidents.delete(world.screens.asMember('owner'), id);

    await world.play(recording, 7, 7);

    expect(await readOnly()).toMatchObject({ state: draft, startedAt: at(2) });
  });

  it('comes to the same drafts when minutes are missed', async () => {
    const describeAll = async (): Promise<unknown[]> =>
      (await listAll()).map(({ name, state, startedAt, resolvedAt }) => [
        ...[name, state, startedAt, resolvedAt],
      ]);
    await world.play(recordedFeeds.outage, 0, 44);
    const everyMinute = await describeAll();
    await world.close();
    world = await FeedWorld.open();

    for (const { feed, minute } of recordedFeeds.outage) {
      await world.put(feed);
      if (minute % 6 === 1) await world.tickAt(minute);
    }

    expect(await describeAll()).toEqual(everyMinute);
    expect(everyMinute).toEqual([['Problem with Payments API', withdrawn, at(10), at(30)]]);
  });
});
