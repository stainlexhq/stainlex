import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  ChangeRefusal,
  createStatusModule,
  IncidentState,
  type IContentRequest,
  type IPublishManifest,
  type ISiteModel,
  type IStatusContentServices,
} from '@stainlex/status';
import { InMemoryPublishTarget } from '@stainlex/status/test-support/in-memory-publish-target';
import {
  buildPass,
  createRealDocumentSource,
  type IPublishRig,
  openPublishRig,
  readFiles,
  requireText,
} from '@stainlex/status/test-support/publish-pass-fixture';
import { requestAs } from '@stainlex/status/test-support/status-incidents-fixture';
import { CountingRandom } from '@stainlex/status/test-support/status-store-fixture';
import { listUnsafeMarkup } from '@stainlex/status/test-support/unsafe-markup';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { NodeSqliteStatusDatabase } from './node-sqlite.status-database.js';

const minuteMs = 60_000;
const incidentId = 'thenewoutage';
const text = '## What happened\n\nA queue filled up. **No payment was lost.**';

let folder: string;
let database: NodeSqliteStatusDatabase;
let rig: IPublishRig;
let content: IStatusContentServices;
let changeCount: number;

/** @returns the request of somebody of the team, for the next change of the full page. */
function next(): IContentRequest {
  changeCount += 1;
  const { change, seenRevision } = requestAs('member', `postmortem ${String(changeCount)}`);
  return { change: { ...change, pageId: 'larkmoorpage' }, seenRevision };
}

/** Puts the page as it is now into the store, a minute later. */
async function publish(): Promise<void> {
  rig.clock.nowMs += minuteMs;
  await buildPass(rig).publish();
}

/** Gives the incident another state, a minute later. */
async function say(state: IncidentState): Promise<void> {
  rig.clock.nowMs += minuteMs;
  await content.incidents.update(next(), incidentId, { state, message: `It is ${state}.` });
}

/** @returns the postmortem and the state of the incident in the public model. */
async function readModelEvent(): Promise<ISiteModel['events'][number] | undefined> {
  const { site } = JSON.parse(await requireText(rig.target, 'publish.json')) as IPublishManifest;
  const model = JSON.parse(await requireText(rig.target, `site/${site}.json`)) as ISiteModel;
  return model.events.find(({ id }) => id === incidentId);
}

/** @returns whether each file for readers that has the whole incident has a text. */
async function findIn(wanted: string): Promise<Record<string, boolean>> {
  const keys = [`incidents/${incidentId}`, 'history.rss', 'history.atom'];
  const files = await readFiles(rig.target, (key) => keys.includes(key));
  return Object.fromEntries([...files].map(([key, file]) => [key, file.includes(wanted)]));
}

/** @returns the state of the incident in `/api/v2`, in the list and on its own. */
async function readApiStates(): Promise<unknown[]> {
  const list = JSON.parse(await requireText(rig.target, 'api/v2/incidents.json')) as {
    incidents: ReadonlyArray<{ id: string; status: string }>;
  };
  const own = JSON.parse(await requireText(rig.target, `api/v2/incidents/${incidentId}.json`)) as {
    incident: { status: string };
  };
  return [list.incidents.find(({ id }) => id === incidentId)?.status, own.incident.status];
}

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'postmortem-'));
  database = await NodeSqliteStatusDatabase.open(join(folder, 'status.sqlite'), 'create');
  const target = new InMemoryPublishTarget({ now: (): Date => rig.clock.now() });
  rig = {
    ...(await openPublishRig(database, target)),
    documentSource: createRealDocumentSource(),
  };
  const { clock, store } = rig;
  content = createStatusModule({ clock, random: new CountingRandom() }).createContentServices(
    store,
  );
  changeCount = 0;
  await content.incidents.open(next(), {
    ...{ id: incidentId, name: 'The queue is full', message: 'We are looking into it.' },
    state: IncidentState.investigating,
  });
});

afterEach(async () => {
  database.close();
  await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

describe('PostmortemService (F50, task 1804)', () => {
  it('takes a postmortem only on a resolved incident', async () => {
    const { postmortems } = content;
    const refused = { refusal: ChangeRefusal.postmortemTooEarly };
    await expect(postmortems.publish(next(), incidentId, text)).rejects.toMatchObject(refused);
    await expect(postmortems.read('larkmoorpage', incidentId)).resolves.toBeNull();

    await say(IncidentState.resolved);
    for (const [unusable, refusal] of [
      [' \n', ChangeRefusal.messageMissing],
      ['x'.repeat(25_001), ChangeRefusal.messageTooLong],
    ] as const) {
      const attempt = postmortems.publish(next(), incidentId, unusable);
      await expect(attempt).rejects.toMatchObject({ refusal });
    }
    rig.clock.nowMs += minuteMs;
    const publishedAtMs = rig.clock.nowMs;
    const change = await postmortems.publish(next(), incidentId, text);
    expect(change).toMatchObject({
      ...{ action: 'publishPostmortem', target: { kind: 'incident', id: incidentId } },
      ...{ writtenTexts: [{ name: 'postmortem', text }], replacedTexts: [] },
    });
    await expect(postmortems.read('larkmoorpage', incidentId)).resolves.toEqual({
      ...{ text, publishedAtMs },
    });

    rig.clock.nowMs += minuteMs;
    const corrected = await postmortems.publish(next(), incidentId, 'Shorter.');
    expect(corrected.replacedTexts).toEqual([{ name: 'postmortem', text }]);
    // The day it came out stays, whatever is corrected later.
    await expect(postmortems.read('larkmoorpage', incidentId)).resolves.toEqual({
      ...{ text: 'Shorter.', publishedAtMs },
    });
    await expect(postmortems.publish(next(), 'nosuchincide', text)).rejects.toMatchObject({
      code: 'Status/TargetMissing',
    });
  });

  it('shows the postmortem state in api v2', async () => {
    await say(IncidentState.resolved);
    await publish();
    expect(await readApiStates()).toEqual(['resolved', 'resolved']);

    await content.postmortems.publish(next(), incidentId, text);
    await publish();
    expect(await readApiStates()).toEqual(['postmortem', 'postmortem']);
    const summary = JSON.parse(await requireText(rig.target, 'api/v2/summary.json')) as {
      incidents: ReadonlyArray<{ id: string }>;
    };
    expect(summary.incidents.map(({ id }) => id)).not.toContain(incidentId);
  });

  it('says the same on the page, in the feeds and in the JSON, also when the incident is open again', async () => {
    const nowhere = {
      ...{ [`incidents/${incidentId}`]: false, 'history.rss': false, 'history.atom': false },
    };
    const everywhere = Object.fromEntries(Object.keys(nowhere).map((key) => [key, true]));
    await say(IncidentState.resolved);
    await content.postmortems.publish(next(), incidentId, text);
    await publish();
    expect(await findIn('A queue filled up')).toEqual(everywhere);
    expect((await readModelEvent())?.postmortem?.text).toBe(text);

    await say(IncidentState.investigating);
    await publish();
    expect(await findIn('A queue filled up')).toEqual(nowhere);
    expect((await readModelEvent())?.postmortem).toBeNull();
    expect(await readApiStates()).toEqual(['investigating', 'investigating']);

    await say(IncidentState.resolved);
    await publish();
    expect(await findIn('A queue filled up')).toEqual(everywhere);
    expect(await readApiStates()).toEqual(['postmortem', 'postmortem']);
  });

  it('takes a postmortem back from every public file at once, also from the older models', async () => {
    const { postmortems } = content;
    const missing = { refusal: ChangeRefusal.postmortemMissing };
    await expect(postmortems.withdraw(next(), incidentId)).rejects.toMatchObject(missing);
    await say(IncidentState.resolved);
    await postmortems.publish(next(), incidentId, text);
    await publish();
    // A later edition leaves the model before it in the store for a day, and that one has the text too.
    await content.incidents.change(next(), incidentId, { name: 'The queue was full' });
    await publish();
    const listTraces = async (): Promise<string[]> =>
      [...(await readFiles(rig.target, () => true)).entries()].flatMap(([key, file]) =>
        file.includes('A queue filled up') ? [key] : [],
      );
    expect((await listTraces()).filter((key) => key.startsWith('site/'))).toHaveLength(2);

    const request = next();
    const change = await postmortems.withdraw(request, incidentId);
    expect(change).toMatchObject({
      ...{ action: 'withdrawPostmortem', replacedTexts: [{ name: 'postmortem', text }] },
    });
    await expect(postmortems.withdraw(request, incidentId)).resolves.toEqual(change);
    await expect(postmortems.withdraw(next(), incidentId)).rejects.toMatchObject(missing);
    await expect(postmortems.read('larkmoorpage', incidentId)).resolves.toBeNull();
    await publish();
    expect(await listTraces()).toEqual([]);
    expect(await readApiStates()).toEqual(['resolved', 'resolved']);

    // Another one is a new postmortem, with a day of its own.
    await postmortems.publish(next(), incidentId, 'Again.');
    await expect(postmortems.read('larkmoorpage', incidentId)).resolves.toEqual({
      ...{ text: 'Again.', publishedAtMs: rig.clock.nowMs },
    });
  });

  it('takes one back while the incident is open again', async () => {
    await say(IncidentState.resolved);
    await content.postmortems.publish(next(), incidentId, text);
    await say(IncidentState.investigating);
    await content.postmortems.withdraw(next(), incidentId);
    await say(IncidentState.resolved);
    await publish();
    expect((await readModelEvent())?.postmortem).toBeNull();
  });

  it('draws the page of an incident of years ago again', async () => {
    await say(IncidentState.resolved);
    await publish();
    await database.writeBatch([
      {
        sql: `WITH RECURSIVE number (n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM number WHERE n < 60)
  INSERT INTO incident (id, pageId, kind, state, name, impact, origin, startedAt, createdAt, updatedAt, resolvedAt)
  SELECT printf('later%07d', n), 'larkmoorpage', 'incident', 'resolved', 'Later', 'minor', 'person', at, at, at, at
  FROM (SELECT n, ?1 + n AS at FROM number)`,
        values: [rig.clock.nowMs + 800 * 24 * 60 * minuteMs],
      },
    ]);
    rig.clock.nowMs += 801 * 24 * 60 * minuteMs;
    await content.postmortems.publish(next(), incidentId, text);
    await publish();
    expect(await readModelEvent()).toBeUndefined();
    const page = await requireText(rig.target, `incidents/${incidentId}`);
    expect(page).toContain('A queue filled up');
  });

  it('keeps the text in the change log when the incident is deleted', async () => {
    await say(IncidentState.resolved);
    await content.postmortems.publish(next(), incidentId, text);
    const { replacedTexts } = await content.incidents.delete(next(), incidentId);
    expect(replacedTexts.at(-1)).toEqual({ name: 'postmortem', text });
  });

  it('draws its Markdown as safely as an update', async () => {
    const hostile = [
      '<script>alert(1)</script>',
      '<img src=x onerror=alert(1)>',
      '[a](javascript:alert(1)) ![b](https://evil.example/pixel.png)',
      '<a href="https://evil.example" onclick="alert(1)">c</a>',
    ].join('\n\n');
    rig.clock.nowMs += minuteMs;
    await content.incidents.update(next(), incidentId, {
      ...{ state: IncidentState.resolved, message: hostile },
    });
    await content.postmortems.publish(next(), incidentId, hostile);
    await publish();

    const files = await readFiles(rig.target, (key) => key === `incidents/${incidentId}`);
    const page = files.get(`incidents/${incidentId}`) ?? '';
    const drawn = [...page.matchAll(/<div class="[^"]*\bwritten\b[^"]*">([\s\S]*?)<\/div>/g)].map(
      ([, markup]) => markup?.trim(),
    );
    // The postmortem, then the update with the same text.
    expect(drawn[0]).toBe(drawn[1]);
    expect(drawn[0]).toContain('&lt;script&gt;');
    expect(listUnsafeMarkup(page)).toEqual([]);
    const markup = page.toLowerCase();
    expect(markup).not.toContain('<img');
    const links = markup.split('<a ').slice(1);
    const linkTags = links.map((rest) => rest.slice(0, rest.indexOf('>')));
    expect(linkTags.join('\n')).not.toMatch(/javascript:|onclick/);
  });
});
