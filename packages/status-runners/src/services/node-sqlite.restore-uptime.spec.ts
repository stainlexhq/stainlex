import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  ComponentStatus,
  EventKind,
  type IComponentFields,
  IncidentState,
  type IRestoreFindings,
  type ISiteEvent,
  type ISiteUptime,
  PublicEventState,
} from '@stainlex/status';
import { minuteMs, setComponent } from '@stainlex/status/test-support/emergency-intake-requests';
import { IntakeWorld } from '@stainlex/status/test-support/emergency-intake-world';
import { readManifest } from '@stainlex/status/test-support/publish-pass-fixture';
import { requestAs, say } from '@stainlex/status/test-support/status-incidents-fixture';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ComponentHistoryService } from '../../../status/src/services/component-history.service.js';
import { CountingRandom } from '../../../status/src/test-support/status-store-fixture.spec-support.js';
import { NodeSqliteStatusDatabase } from './node-sqlite.status-database.js';

const hourMs = 60 * minuteMs;
const { degradedPerformance, majorOutage, operational, partialOutage } = ComponentStatus;
const [payments, webhooks, sandbox] = ['paymentsapi1', 'webhooks0001', 'sandbox00001'];

let folder: string;
let world: IntakeWorld;
let changeCount = 0;
const databases: NodeSqliteStatusDatabase[] = [];

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'restore-uptime-'));
  world = await IntakeWorld.open(await openFile());
});

afterEach(async () => {
  databases.splice(0).forEach((database) => {
    database.close();
  });
  await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

async function openFile(backup?: Uint8Array): Promise<NodeSqliteStatusDatabase> {
  const path = join(folder, `${String(databases.length)}.sqlite`);
  if (backup !== undefined) await writeFile(path, backup);
  const database = await NodeSqliteStatusDatabase.open(path, 'create');
  databases.push(database);
  await database.readAll({ sql: 'PRAGMA synchronous = OFF', values: [] });
  return database;
}

function nextRequest(): ReturnType<typeof requestAs> {
  changeCount += 1;
  return requestAs('member', `uptime ${String(changeCount)}`);
}

/** Changes a component by hand, publishes it, and lets an hour pass. */
async function change(
  { page }: IntakeWorld,
  id: string,
  fields: Partial<IComponentFields>,
): Promise<void> {
  await page.services.components.change(nextRequest(), id, fields);
  await world.publish();
  world.wait(hourMs);
}

/** Sets a component by hand, one status after another, each for an hour. */
async function setByHand(id: string, ...statuses: readonly ComponentStatus[]): Promise<void> {
  for (const ownStatus of statuses) await change(world, id, { ownStatus });
}

/** Loses the server: the backup takes its place, and the page is caught up and published. */
async function restore(backup: Uint8Array, from = world): Promise<IntakeWorld> {
  const restored = await from.restore(await openFile(backup));
  await restored.buildServer().publish();
  return restored;
}

/** @returns what the page says of the uptime of each component that shows it. */
async function readUptimes(): Promise<ReadonlyMap<string, ISiteUptime | null>> {
  const { components } = await world.readModel();
  return new Map(components.map(({ id, uptime }) => [id, uptime]));
}

async function readPercent(id: string): Promise<number | null | undefined> {
  return (await readUptimes()).get(id)?.uptimePercent;
}

async function readFindings(restored: IntakeWorld): Promise<IRestoreFindings | null> {
  return restored.createCatchUp().readFindings('page');
}

/** @returns what each component showed, and when. */
async function readSpans(): Promise<ReadonlyArray<ISiteUptime['spans'] | undefined>> {
  return [...(await readUptimes()).values()].map((uptime) => uptime?.spans);
}

/** Picks the same things for the same seed. */
class Lehmer {
  constructor(private state: number) {}

  pick<TChoice>(choices: readonly TChoice[]): TChoice {
    this.state = (this.state * 48_271) % 2_147_483_647;
    return choices[this.state % choices.length] as TChoice;
  }
}

/** Ends the downtime that is running, or starts one. */
async function changeDowntime(id: string, events: readonly ISiteEvent[]): Promise<void> {
  const { downtimes } = world.page.services;
  const running = events.find(({ state }) => state === PublicEventState.inProgress);
  if (running !== undefined) {
    const end = { state: IncidentState.completed, message: 'Done.' };
    await downtimes.update(nextRequest(), running.id, end);
    return;
  }
  const scheduledFor = world.page.clock.nowMs + minuteMs;
  const { target } = await downtimes.open(nextRequest(), {
    ...{ name: 'Upgrade', message: 'Planned.', componentIds: [id] },
    ...{ scheduledFor, scheduledUntil: scheduledFor + hourMs },
  });
  world.wait(minuteMs);
  const start = { state: IncidentState.inProgress, message: 'We start.' };
  await downtimes.update(nextRequest(), target.id, start);
}

/** Changes the page in one of the ways that change what its components show, with or without the admin. */
async function doSomething(random: Lehmer, isWithoutAdmin: boolean): Promise<void> {
  const id = random.pick([payments, webhooks]);
  const status = random.pick([majorOutage, partialOutage, degradedPerformance, operational]);
  if (isWithoutAdmin) {
    await world.write(setComponent(status));
    return;
  }
  const { components, incidents } = world.page.services;
  const { events } = await world.readModel();
  const open = events.find(
    ({ kind, state }) => kind === EventKind.incident && state !== PublicEventState.resolved,
  );
  const deed = random.pick(['hand', 'hand', 'open', 'update', 'resolve', 'downtime']);
  if (deed === 'downtime') {
    await changeDowntime(id, events);
  } else if (deed === 'hand') {
    await components.change(nextRequest(), id, { ownStatus: status });
  } else if (deed === 'open' || open === undefined) {
    await incidents.open(nextRequest(), {
      ...{ name: 'It fails', message: 'We look.', state: IncidentState.investigating },
      components: [say(id, status)],
    });
  } else {
    const isEnd = deed === 'resolve';
    await incidents.update(nextRequest(), open.id, {
      ...{ message: 'News.', ...(isEnd ? { state: IncidentState.resolved } : {}) },
      ...(isEnd ? {} : { components: [say(id, status)] }),
    });
  }
  await world.publish();
}

/** Works the whole record of a component out again from the claims, as every change in the past does in part. */
async function rebuildRecord({ page }: IntakeWorld, componentId: string): Promise<void> {
  const history = new ComponentHistoryService(new CountingRandom(99));
  await page.store.contentWrites.write({
    ...nextRequest(),
    change: {
      ...nextRequest().change,
      ...{ action: 'change', target: { kind: 'component' as never, id: componentId } },
      writtenTexts: [],
    },
    plan: async ({ reader }) => ({
      statements: await history.planSpans(reader, [{ componentId, startMs: 0 }]),
      replacedTexts: [],
    }),
  });
}

describe('the uptime over a restore (F50, design part 3 §16.2)', () => {
  it('takes back an outage by hand that was over before the server was lost', async () => {
    const backup = await world.page.database.backUp();
    await setByHand(payments, majorOutage, operational);
    const before = await readUptimes();
    expect(before.get(payments)?.uptimePercent).toBeLessThan(96);

    const restored = await restore(backup);

    expect(await readUptimes()).toEqual(before);
    expect((await readFindings(restored))?.lostRecords).toEqual([]);
  });

  it('keeps it when the record is worked out again', async () => {
    const backup = await world.page.database.backUp();
    await setByHand(payments, majorOutage, operational);
    const before = await readUptimes();

    const restored = await restore(backup);
    await rebuildRecord(restored, payments);
    await restored.publish();

    expect(await readUptimes()).toEqual(before);
  });

  it('takes back an outage by hand that is still open, from when it began', async () => {
    const backup = await world.page.database.backUp();
    await setByHand(payments, partialOutage, majorOutage);
    const before = (await readUptimes()).get(payments)?.spans;

    const restored = await restore(backup);
    expect((await readUptimes()).get(payments)?.spans).toEqual(before);

    world.wait(hourMs);
    await restored.page.services.components.change(nextRequest(), payments, {
      ownStatus: operational,
    });
    await restored.publish();
    const spans = (await readUptimes()).get(payments)?.spans;
    expect(spans?.map(({ status }) => status)).toEqual([
      ...[operational, partialOutage, majorOutage, operational],
    ]);
  });

  it('takes back several in a row, and what lay between them', async () => {
    const backup = await world.page.database.backUp();
    await setByHand(payments, majorOutage, operational, partialOutage, degradedPerformance);
    await setByHand(webhooks, partialOutage, majorOutage, operational);
    const before = await readUptimes();

    await restore(backup);

    expect(await readUptimes()).toEqual(before);
  });

  it('ends an outage that the backup has open when readers saw it end', async () => {
    await setByHand(payments, majorOutage);
    const backup = await world.page.database.backUp();
    world.wait(hourMs);
    await setByHand(payments, operational);
    const before = await readUptimes();
    world.wait(3 * hourMs);

    await restore(backup);

    expect(await readUptimes()).toEqual(before);
  });

  it('counts an outage once that an incident claims too', async () => {
    const backup = await world.page.database.backUp();
    const { incidents } = world.page.services;
    await setByHand(payments, partialOutage);
    const { target } = await incidents.open(nextRequest(), {
      ...{ name: 'Payments fail', message: 'We look.', state: IncidentState.investigating },
      components: [say(payments, majorOutage), say(webhooks, majorOutage)],
    });
    world.wait(hourMs);
    await incidents.update(nextRequest(), target.id, {
      ...{ state: IncidentState.resolved, message: 'Over.' },
    });
    await world.publish();
    world.wait(hourMs);
    await setByHand(payments, operational);
    const before = await readUptimes();

    const restored = await restore(backup);

    expect(await readUptimes()).toEqual(before);
    const byHand = await restored.page.store.reader.readAll({
      sql: "SELECT status FROM componentClaim WHERE componentId = ?1 AND claimedBy = 'hand'",
      values: [webhooks],
    });
    expect(byHand).toEqual([{ status: operational }]);
  });

  it('takes back the record of a component that was made after the backup', async () => {
    const backup = await world.page.database.backUp();
    const { target } = await world.page.services.components.create(nextRequest(), {
      name: 'Reports',
    });
    world.wait(hourMs);
    await setByHand(target.id, majorOutage, operational);
    const { incidents } = world.page.services;
    const { target: incident } = await incidents.open(nextRequest(), {
      ...{ name: 'Reports fail', message: 'We look.', state: IncidentState.investigating },
      components: [say(target.id, partialOutage)],
    });
    world.wait(hourMs);
    await incidents.update(nextRequest(), incident.id, {
      ...{ state: IncidentState.resolved, message: 'Over.' },
    });
    await world.publish();
    const before = await readUptimes();

    const restored = await restore(backup);

    expect(await readUptimes()).toEqual(before);
    // Without the incident the component worked all the time, so its record has no hole under it.
    const [claims] = await restored.page.store.reader.readAll<{ holes: number }>({
      sql: `SELECT COUNT(*) AS holes FROM componentClaim AS one WHERE componentId = ?1 AND claimedBy = 'hand' AND endedAt IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM componentClaim AS other WHERE other.componentId = ?1 AND claimedBy = 'hand' AND other.startedAt = one.endedAt)`,
      values: [target.id],
    });
    expect(claims?.holes).toBe(0);
  });

  it('leaves an archived component as it is, and asks about one that was archived since', async () => {
    await world.page.services.components.archive(nextRequest(), webhooks);
    await world.publish();
    const backup = await world.page.database.backUp();
    await setByHand(payments, majorOutage, operational);
    await world.page.services.components.archive(nextRequest(), payments);
    await world.publish();

    const restored = await restore(backup);

    expect(await readFindings(restored)).toMatchObject({ components: [{ id: payments }] });
    const [row] = await restored.page.store.reader.readAll<{ archivedAt: number | null }>({
      sql: 'SELECT archivedAt FROM component WHERE id = ?1',
      values: [webhooks],
    });
    expect(row?.archivedAt).not.toBeNull();
  });

  it('takes back what was set without the admin and never taken in', async () => {
    const backup = await world.page.database.backUp();
    for (const status of [majorOutage, operational]) {
      await world.write(setComponent(status));
      world.wait(hourMs);
    }
    const before = await readUptimes();
    expect(before.get(payments)?.uptimePercent).toBeLessThan(96);

    const restored = await restore(backup);
    await restored.publish();

    expect(await readUptimes()).toEqual(before);
  });

  it('keeps what was recorded here and not published yet, when the backup knows the page', async () => {
    await world.page.services.components.change(nextRequest(), payments, {
      ownStatus: majorOutage,
    });
    world.wait(hourMs);
    await world.page.services.components.change(nextRequest(), payments, {
      ownStatus: operational,
    });
    world.wait(hourMs);
    const backup = await world.page.database.backUp();

    await restore(backup);

    expect(await readPercent(payments)).toBeLessThan(96);
  });

  it.each(Array.from({ length: 30 }, (_, place) => place + 1))(
    'takes back whatever happened, in any order (%i)',
    async (seed) => {
      const random = new Lehmer(seed);
      const backupAt = random.pick([1, 3, 5, 7, 9, 11]);
      let backup = await world.page.database.backUp();
      for (let step = 0; step < 12; step += 1) {
        if (step === backupAt) backup = await world.page.database.backUp();
        await doSomething(random, step > 8);
        world.wait(random.pick([7, 30, 90]) * minuteMs);
      }
      const before = await readSpans();

      const restored = await restore(backup);
      expect(await readSpans()).toEqual(before);
      expect((await readFindings(restored))?.lostRecords).toEqual([]);

      for (const id of [payments, webhooks]) await rebuildRecord(restored, id);
      await restored.publish();
      expect(await readSpans()).toEqual(before);
    },
  );

  it('names a component when the page has an outage next to what was not published yet', async () => {
    const { components } = world.page.services;
    for (const ownStatus of [majorOutage, operational]) {
      await components.change(nextRequest(), payments, { ownStatus });
      world.wait(hourMs);
    }
    const backup = await world.page.database.backUp();
    for (const status of [partialOutage, operational]) {
      await world.write(setComponent(status));
      world.wait(hourMs);
    }

    const restored = await restore(backup);

    const [spans] = await readSpans();
    expect(spans?.map(({ status }) => status)).toEqual([operational, majorOutage, operational]);
    expect((await readFindings(restored))?.lostRecords).toEqual([{ id: payments, name: payments }]);
  });

  it('reads a page of the release before, with each imported day by itself', async () => {
    const backup = await world.page.database.backUp();
    await setByHand(payments, majorOutage, operational);
    const { site } = await readManifest(world.target);
    const file = world.target.files.get(`site/${site}.json`);
    if (file === undefined) throw new Error('The page is published.');
    const model = await world.readModel();
    const { linkedPages: _, ...old } = { ...model, schemaVersion: 1 };
    const days = ['2026-12-20', '2026-12-21'].map((day) => ({
      ...{ day, majorSeconds: 60, partialSeconds: 0 },
    }));
    old.components[0]?.uptime?.importedDays.push(...days);
    file.bytes = new TextEncoder().encode(JSON.stringify(old));

    await restore(backup);

    const uptime = (await readUptimes()).get(payments);
    expect(uptime?.spans).toEqual(model.components[0]?.uptime?.spans);
    expect(uptime?.importedDays).toEqual([{ ...days[0], dayCount: 2 }]);
  });

  it('takes back the days that an import has counted, and changes nothing the second time', async () => {
    const backup = await world.page.database.backUp();
    await world.page.database.writeBatch([
      {
        sql: `INSERT INTO componentDay (componentId, day, majorSeconds, partialSeconds)
  SELECT ?1, date(?2 / 1000 - value * 86400, 'unixepoch'), 3600, 60 FROM json_each('[2, 3, 4, 9]')`,
        values: [payments, world.page.clock.nowMs],
      },
    ]);
    await setByHand(payments, majorOutage, operational);
    const before = await readUptimes();
    expect(before.get(payments)?.importedDays).toHaveLength(2);

    await restore(backup);
    expect(await readUptimes()).toEqual(before);

    await restore(backup);
    expect(await readUptimes()).toEqual(before);
  });

  it('takes back what an incident of after the backup claimed that was deleted again', async () => {
    const backup = await world.page.database.backUp();
    const { incidents } = world.page.services;
    const { target } = await incidents.open(nextRequest(), {
      ...{ name: 'Payments fail', message: 'We look.', state: IncidentState.investigating },
      components: [say(payments, majorOutage)],
    });
    await world.publish();
    world.wait(hourMs);
    await incidents.delete(nextRequest(), target.id);
    await world.publish();
    const before = await readUptimes();
    expect(before.get(payments)?.uptimePercent).toBeLessThan(96);

    await restore(backup);

    expect(await readUptimes()).toEqual(before);
  });

  it('names a component whose uptime the page does not show, when it was changed since', async () => {
    const backup = await world.page.database.backUp();
    await setByHand(sandbox, majorOutage, operational);

    const restored = await restore(backup);

    const named = [{ id: sandbox, name: sandbox }];
    expect((await readFindings(restored))?.lostRecords).toEqual(named);
    // Publishing changes nothing about it: only an owner's press ends it.
    await restored.publish();
    expect((await readFindings(restored))?.lostRecords).toEqual(named);
  });

  it('names a component whose incident ended and was deleted after the backup', async () => {
    const { incidents } = world.page.services;
    const { target } = await incidents.open(nextRequest(), {
      ...{ name: 'Payments fail', message: 'We look.', state: IncidentState.investigating },
      components: [say(payments, majorOutage)],
    });
    await world.publish();
    world.wait(hourMs);
    const backup = await world.page.database.backUp();
    await incidents.delete(nextRequest(), target.id);
    await world.publish();
    world.wait(hourMs);

    const restored = await restore(backup);

    expect(await readFindings(restored)).toMatchObject({
      incidents: [{ id: target.id }],
      lostRecords: [{ id: payments, name: payments }],
    });
  });
});
