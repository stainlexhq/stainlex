import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { InMemoryPublishTarget } from '@stainlex/status/test-support/in-memory-publish-target';
import { ProcessSwitch } from '@stainlex/status/test-support/process-switch';
import {
  buildPass,
  changeIncident,
  changePage,
  createRealDocumentSource,
  deleteIncident,
  type IPublishRig,
  openPublishRig,
  readFiles,
  readManifest,
} from '@stainlex/status/test-support/publish-pass-fixture';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { NodeSqliteStatusDatabase } from './node-sqlite.status-database.js';

const minuteMs = 60_000;
const dayMs = 24 * 60 * minuteMs;

/** An incident of August, long before the 90 days, with 55 newer ones after it. */
const oldId = 'oldoutage001';
const oldKeys = [`api/v2/incidents/${oldId}.json`, 'history/2026-08', `incidents/${oldId}`];

/** An id as Instatus makes them. */
const longId = 'cl9x2m1q8zp0000k3j9xabcde1';

let folder: string;
let database: NodeSqliteStatusDatabase;

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'old-pages-'));
  database = await NodeSqliteStatusDatabase.open(join(folder, 'status.sqlite'), 'create');
});

afterEach(async () => {
  database.close();
  await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

/** Opens a published page with a history the public model does not hold. The store has the clock of the page. */
async function openOldPage(id = oldId): Promise<IPublishRig> {
  const target = new InMemoryPublishTarget({ now: (): Date => rig.clock.now() });
  const rig: IPublishRig = {
    ...(await openPublishRig(database, target)),
    documentSource: createRealDocumentSource(),
  };
  await changePage(rig, 'history', {
    sql: `WITH RECURSIVE number (n) AS (SELECT 0 UNION ALL SELECT n + 1 FROM number WHERE n < 55)
  INSERT INTO incident (id, pageId, kind, state, name, impact, origin, startedAt, createdAt, updatedAt, resolvedAt)
  SELECT CASE n WHEN 0 THEN ?1 ELSE printf('incident%04d', n) END, page.id, 'incident', 'resolved',
    CASE n WHEN 0 THEN 'The old outage' ELSE 'Outage ' || n END, 'minor', 'person', at, at, at, at
  FROM (SELECT n, CASE n WHEN 0 THEN ?2 ELSE ?3 + n * 60000 END AS at FROM number), page
  WHERE page.id = 'larkmoorpage'`,
    values: [id, Date.UTC(2026, 7, 10), Date.UTC(2026, 11, 24)],
  });
  await buildPass(rig).publish();
  return rig;
}

/** Runs a pass a minute later. @returns the keys it wrote. */
async function publishLater(rig: IPublishRig): Promise<string[]> {
  rig.clock.nowMs += minuteMs;
  const processSwitch = new ProcessSwitch();
  await buildPass(rig, processSwitch).publish();
  return processSwitch.writtenKeys;
}

describe('pages of what has left the public model (F50, task 1736)', () => {
  it('draws an old incident and its month, though the model does not hold them', async () => {
    const rig = await openOldPage();
    const { files } = await readManifest(rig.target);
    expect(Object.keys(files)).toEqual(
      expect.arrayContaining([...oldKeys, 'history/2026-09', 'history/2026-12']),
    );
    const texts = await readFiles(rig.target, (key) => oldKeys.includes(key));
    for (const key of oldKeys) expect(texts.get(key)).toContain('The old outage');
    expect(texts.get('history/2026-08')).toContain('data-status-serial="final"');
    expect(texts.get('history/2026-08')).toContain('/history/2026-09');

    expect(await publishLater(rig)).toEqual(['live.json']);
  });

  it('writes an old page again only when an incident of it changes', async () => {
    const rig = await openOldPage();
    await changeIncident(rig, 'outage000001', 'It is worse');
    const written = await publishLater(rig);
    expect(written).toContain('index.html');
    expect(written.filter((key) => oldKeys.includes(key))).toEqual([]);

    await changeIncident(rig, oldId, 'What it was');
    expect(await publishLater(rig)).toEqual(expect.arrayContaining(oldKeys));
    const texts = await readFiles(rig.target, (key) => oldKeys.includes(key));
    for (const key of oldKeys) expect(texts.get(key)).toContain('What it was');
  });

  it('removes a deleted old incident, and keeps the page of its month', async () => {
    const rig = await openOldPage();
    await deleteIncident(rig, oldId);
    await publishLater(rig);
    const texts = await readFiles(rig.target, (key) => !key.startsWith('site/'));
    expect(JSON.stringify([...texts])).not.toMatch(/oldoutage001|The old outage/);
    expect(texts.get('history/2026-08')).toContain('August 2026');
    expect(await publishLater(rig)).toEqual(['live.json']);
  });

  it('keeps the page of an incident on the day it leaves the model', async () => {
    const rig = await openOldPage();
    const key = 'incidents/slowreports1';
    const before = (await readFiles(rig.target)).get(key);
    rig.clock.nowMs += 120 * dayMs;
    const written = await publishLater(rig);
    expect((await readManifest(rig.target)).files).toHaveProperty([key]);
    expect(written).toContain('index.html');
    expect(written).not.toContain(key);
    expect((await readFiles(rig.target)).get(key)).toBe(before);
  });

  it('keeps the page of an old incident with a long id', async () => {
    const rig = await openOldPage(longId);
    const keys = [`api/v2/incidents/${longId}.json`, `incidents/${longId}`];
    const before = await readFiles(rig.target, (key) => keys.includes(key));
    expect([...before.keys()].sort()).toEqual(keys);
    // News that no incident has: the old pages are left as they are.
    await changePage(rig, 'colour', {
      sql: "UPDATE page SET settingsJson = json_set(settingsJson, '$.accentColour', '#123456')",
      values: [],
    });
    expect((await publishLater(rig)).filter((key) => keys.includes(key))).toEqual([]);
    expect(Object.keys((await readManifest(rig.target)).files)).toEqual(
      expect.arrayContaining(keys),
    );
    expect(await readFiles(rig.target, (key) => keys.includes(key))).toEqual(before);

    await deleteIncident(rig, longId);
    await publishLater(rig);
    expect((await readFiles(rig.target, (key) => keys.includes(key))).size).toBe(0);
  });

  it('puts back an old page that somebody deleted', async () => {
    const rig = await openOldPage();
    const before = await readFiles(rig.target, (key) => oldKeys.includes(key));
    for (const key of oldKeys) await rig.target.delete(key);
    await publishLater(rig);
    expect(await readFiles(rig.target, (key) => oldKeys.includes(key))).toEqual(before);
  });

  it('keeps an old style for a day, and as long as an old page loads it', async () => {
    const rig = await openOldPage();
    const readStyle = async (key: string): Promise<string> =>
      /assets\/\w+\.css/.exec((await readFiles(rig.target)).get(key) ?? '')?.[0] ?? '';
    const setColour = (colour: string): Promise<void> =>
      changePage(rig, colour, {
        sql: "UPDATE page SET settingsJson = json_set(settingsJson, '$.accentColour', ?1)",
        values: [colour],
      });
    const firstStyle = await readStyle('index.html');
    await setColour('#123456');
    await publishLater(rig);
    const secondStyle = await readStyle('index.html');
    expect(await readStyle(`incidents/${oldId}`)).toBe(firstStyle);
    await setColour('#654321');
    await publishLater(rig);

    // The old incident's page still loads the first style. Nobody reads old pages to find out, so both stay.
    const listKeys = async (): Promise<string[]> => [...(await readFiles(rig.target)).keys()];
    expect(await listKeys()).toEqual(expect.arrayContaining([firstStyle, secondStyle]));
    rig.clock.nowMs += dayMs;
    await publishLater(rig);
    expect(await listKeys()).toEqual(expect.arrayContaining([firstStyle, secondStyle]));
    // No page loads a model: the live one is left, and the one before it, which was dropped just now.
    await publishLater(rig);
    expect((await listKeys()).filter((key) => key.startsWith('site/'))).toHaveLength(2);

    // Drawn again, it loads the present one.
    await changeIncident(rig, oldId, 'What it was');
    await publishLater(rig);
    expect(await readStyle(`incidents/${oldId}`)).toBe(await readStyle('index.html'));
    await publishLater(rig);
    const keys = await listKeys();
    expect(keys).not.toContain(firstStyle);
    expect(keys).not.toContain(secondStyle);
  });
});
