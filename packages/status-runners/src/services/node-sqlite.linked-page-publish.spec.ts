import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { type ISiteModel, LinkedPageState, PublishResult } from '@stainlex/status';
import { InMemoryPublishTarget } from '@stainlex/status/test-support/in-memory-publish-target';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { resolvePublishHeaders } from '../../../status/src/services/publish-headers.function.js';
import {
  buildPass,
  changePage,
  type IPublishRig,
  openPublishRig,
  readFrontModel,
  readManifest,
  toBody,
} from '../../../status/src/test-support/publish-pass-fixture.spec-support.js';
import { NodeSqliteStatusDatabase } from './node-sqlite.status-database.js';

const minuteMs = 60_000;
const { degraded, operational, unknown } = LinkedPageState;

/** Notes a good read of the full database's linked page, as the reader does. */
async function noteRead(
  { clock, store }: IPublishRig,
  state: LinkedPageState,
  stateSince: number,
): Promise<void> {
  await store.outsideWrites.write([
    {
      sql: 'UPDATE linkedPageRead SET state = ?1, stateSince = ?2, readAt = ?3',
      values: [state, stateSince, clock.nowMs],
    },
  ]);
}

async function requireFrontModel({ target }: IPublishRig): Promise<ISiteModel> {
  const model = await readFrontModel(target);
  if (model === null) throw new Error('There is no front page.');
  return model;
}

let folder: string;
let database: NodeSqliteStatusDatabase;
let rig: IPublishRig;

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'linked-page-publish-'));
  database = await NodeSqliteStatusDatabase.open(join(folder, 'status.sqlite'), 'create');
  rig = await openPublishRig(database, new InMemoryPublishTarget());
  await buildPass(rig).publish();
});

afterEach(async () => {
  database.close();
  await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

describe('the list of other status pages in a publishing pass (F50, task 1855)', () => {
  it('gives a new state a new time of change', async () => {
    rig.clock.nowMs += minuteMs;
    const readMs = rig.clock.nowMs;
    await noteRead(rig, operational, readMs);
    rig.clock.nowMs += 5000;
    expect((await buildPass(rig).publish()).result).toBe(PublishResult.published);
    const answering = await requireFrontModel(rig);
    expect(answering.changedAtMs).toBe(readMs);
    expect(answering.linkedPages).toMatchObject([{ state: operational, sinceMs: readMs }]);

    // Read again and the same: no new edition, and nothing in the page says when it was read.
    rig.clock.nowMs = readMs + minuteMs;
    await noteRead(rig, operational, readMs);
    expect((await buildPass(rig).publish()).result).toBe(PublishResult.unchanged);
  });

  it('says that nothing is known five minutes after the last read, though nobody writes it', async () => {
    rig.clock.nowMs += minuteMs;
    const readMs = rig.clock.nowMs;
    await noteRead(rig, operational, readMs);
    await buildPass(rig).publish();

    // Nobody reads it any more, and nothing is written: it is unknown all the same.
    rig.clock.nowMs = readMs + 5 * minuteMs - 1;
    expect((await buildPass(rig).publish()).result).toBe(PublishResult.unchanged);
    rig.clock.nowMs = readMs + 5 * minuteMs + 7000;
    expect((await buildPass(rig).publish()).result).toBe(PublishResult.published);
    const silent = await requireFrontModel(rig);
    expect(silent.changedAtMs).toBe(readMs + 5 * minuteMs);
    expect(silent.linkedPages).toMatchObject([
      { state: unknown, sinceMs: readMs, stateBefore: operational },
    ]);

    await noteRead(rig, degraded, rig.clock.nowMs);
    await buildPass(rig).publish();
    expect((await requireFrontModel(rig)).changedAtMs).toBe(rig.clock.nowMs);
  });

  it('dates the states that the admin brings back after a command took them away', async () => {
    rig.clock.nowMs += minuteMs;
    const since = rig.clock.nowMs;
    await noteRead(rig, operational, since);
    await buildPass(rig).publish();
    // The command names itself in `publish.json`; what else it does is tested beside it.
    const manifest = await readManifest(rig.target);
    const document = { ...manifest, writer: 'cli', changedAtMs: since + 2000 };
    await rig.target.write(
      ...(['publish.json', toBody(JSON.stringify(document))] as const),
      resolvePublishHeaders('publish.json'),
    );
    rig.clock.nowMs += minuteMs;
    await noteRead(rig, operational, since);

    await buildPass(rig).publish();
    expect(await requireFrontModel(rig)).toMatchObject({
      ...{ changedAtMs: rig.clock.nowMs, linkedPages: [{ state: operational, sinceMs: since }] },
    });
  });

  it('keeps the logo of a linked page through a sweep', async () => {
    const logoKey = 'assets/supplier1.png';
    await rig.target.write(logoKey, toBody('image'), resolvePublishHeaders(logoKey));
    expect((await readManifest(rig.target)).images).toContain(logoKey);
    const times = (await rig.target.list('')).map(({ modifiedAt }) => modifiedAt.getTime());
    rig.clock.nowMs = Math.max(rig.clock.nowMs, ...times) + 25 * 60 * minuteMs;
    await buildPass(rig).publish();
    expect(await rig.target.read(logoKey)).not.toBeNull();

    // Once no line names it, it is noted as dropped like any other image.
    await changePage(rig, 'gone', { sql: 'UPDATE linkedPage SET logoKey = NULL', values: [] });
    await buildPass(rig).publish();
    const { dropped, images } = await readManifest(rig.target);
    expect(images).not.toContain(logoKey);
    expect(dropped).toHaveProperty([logoKey], rig.clock.nowMs);
  });
});
