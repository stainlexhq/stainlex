import {
  ChangeActorKind,
  createStatusModule,
  type IStatusClockServices,
  IncidentState,
  type ISiteEvent,
} from '@stainlex/status';
import { SettableGate } from '@stainlex/status/test-support/status-clock-fixture';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ImportWorld } from '../test-support/import-world.spec-support.js';
import {
  type IEventParts,
  readAccountWith,
} from '../test-support/statuspage-events.spec-support.js';
import {
  type IStandInAccount,
  readRecordedAccount,
} from '../test-support/statuspage-stand-in.spec-support.js';

const [minuteMs, hourMs] = [60_000, 3_600_000];

let world: ImportWorld;

beforeEach(async () => {
  world = await ImportWorld.open();
});

afterEach(() => world.close());

/** Brings an account over, with everything that belongs to it. @returns what must be done by hand. */
async function bring(account?: IStandInAccount): Promise<readonly object[]> {
  if (account !== undefined) {
    await world.close();
    world = await ImportWorld.open(account);
  }
  return world.bringEventsOver(await world.bringOver());
}

/** @returns what a server that has just started does by itself. */
function startServer(): IStatusClockServices {
  const { access } = world;
  return createStatusModule(access.parts).createClockServices(
    access.server.store,
    new SettableGate(),
  );
}

/** Lets a server that has just started do all it does in a minute. @returns what it would tell the team. */
async function runMinute(): Promise<readonly object[]> {
  const server = startServer();
  const { id } = world.statuspage.account.page;
  await server.timeSteps.takeDueSteps(id);
  await server.downtimeReminders.remindDue(id);
  await server.noticeRelease.releaseDue(id);
  return [
    ...(await server.waitingSteps.listNotices(id)),
    ...(await server.downtimeNotices.listSoon(id)),
    ...(await server.downtimeNotices.listHeld(id)),
    ...(await server.downtimeNotices.listMissed(id)),
    ...(await server.incidentReminders.listNotices(id)),
  ];
}

/** Moves the clock to a moment. */
function goTo(moment: string): void {
  const { clock } = world.access;
  clock.advance(Date.parse(moment) - clock.now().getTime());
}

/** @returns how many notices and deliveries there are. */
async function countNotices(): Promise<number> {
  const rows = await world.access.server.store.reader.readAll<object>({
    sql: 'SELECT id FROM notice UNION ALL SELECT noticeId FROM delivery',
    values: [],
  });
  return rows.length;
}

/** @returns a downtime as readers get it. */
async function findPublic(id: string): Promise<ISiteEvent> {
  const event = (await world.readPublicModel()).events.find((one) => one.id === id);
  if (event === undefined) throw new Error(`Readers do not get ${id}.`);
  return event;
}

/** A maintenance of an account with one component that it names. */
function describeWork(parts: IEventParts): IEventParts {
  const switches = { scheduled_auto_in_progress: true, scheduled_auto_completed: true };
  return { ...switches, scheduled_remind_prior: true, ...parts };
}

describe('ImportDowntimeService (F50, task 1805)', () => {
  it('tells nobody', async () => {
    const account = readRecordedAccount();
    account.incidents = account.incidents.map((incident) => ({
      ...incident,
      scheduled_remind_prior: true,
      incident_updates: incident.incident_updates.map((update) => ({
        ...update,
        deliver_notifications: true,
      })),
    }));
    await world.close();
    world = await ImportWorld.open(account);
    // Each maintenance that is not over says that people are to be told when it starts and ends.
    world.statuspage.answerFirst = (path): null | { status: number; body: object } => {
      const id = /\/incidents\/(\w+)$/.exec(path)?.[1];
      const incident = account.incidents.find((one) => one.id === id);
      if (incident === undefined) return null;
      const isTelling = {
        auto_transition_deliver_notifications_at_start: true,
        auto_transition_deliver_notifications_at_end: true,
        auto_transition_to_maintenance_state: true,
        auto_transition_to_operational_state: true,
      };
      return { status: 200, body: { ...incident, ...isTelling } };
    };
    const importId = await world.bringOver();
    await world.access.server.store.outsideWrites.write([
      {
        sql: `INSERT INTO subscriber (id, pageId, channel, address, addressHash, state, isWholePage, linkToken, createdAt,
    confirmedAt, consentJson) VALUES ('person', ?1, 'email', 'person@example.com', 'hash', 'active', 1, 'token', 1, 1, '{}')`,
        values: [account.page.id],
      },
    ]);

    await world.bringEventsOver(importId);

    // Every hour for 32 days, and around the start and the end of what is still to come, each time after a restart.
    const told: object[] = [];
    const startMs = world.access.clock.now().getTime();
    const moments = Array.from({ length: 32 * 24 }, (_value, hour) => startMs + hour * hourMs);
    const { scheduledForMs, scheduledUntilMs } = await findPublic('incident0001');
    for (const moment of [scheduledForMs, scheduledUntilMs]) {
      for (const minutes of [-60, -45, -1, 0, 1, 5]) {
        moments.push((moment ?? 0) + minutes * minuteMs);
      }
    }
    for (const moment of moments.toSorted((a, b) => a - b)) {
      goTo(new Date(moment).toISOString());
      told.push(...(await runMinute()));
    }
    expect(told).toEqual([]);
    expect(await countNotices()).toBe(0);
    expect((await findPublic('incident0001')).state).toBe('completed');

    // What a person says here afterwards is told as ever.
    const actor = { kind: ChangeActorKind.member, id: 'anna' };
    await world.contents.incidents.update(
      { seenRevision: null, change: { id: 'news', pageId: account.page.id, actor } },
      'incident0005',
      { state: IncidentState.resolved, message: 'Over.' },
    );
    expect(await countNotices()).toBe(1);
  }, 180_000);

  it('runs a future maintenance here', async () => {
    await bring();
    expect(await findPublic('incident0001')).toMatchObject({
      ...{ state: 'scheduled', scheduledForMs: Date.parse('2027-01-29T16:19:47.643Z') },
      scheduledUntilMs: Date.parse('2027-01-29T18:19:47.644Z'),
    });

    goTo('2027-01-29T16:19:46Z');
    await runMinute();
    expect((await findPublic('incident0001')).state).toBe('scheduled');
    expect((await world.findPublicComponent('component006')).shownStatus).toBe('operational');

    goTo('2027-01-29T16:20:00Z');
    await runMinute();
    const running = await findPublic('incident0001');
    expect(running).toMatchObject({
      ...{ state: 'in_progress', startedAtMs: Date.parse('2027-01-29T16:19:47.643Z') },
    });
    expect((await world.findPublicComponent('component006')).shownStatus).toBe('under_maintenance');

    goTo('2027-01-29T18:20:00Z');
    await runMinute();
    expect(await findPublic('incident0001')).toMatchObject({
      ...{ state: 'completed', resolvedAtMs: Date.parse('2027-01-29T18:19:47.644Z') },
    });
    expect((await world.findPublicComponent('component006')).shownStatus).toBe('operational');
  });

  it('takes a maintenance in any state', async () => {
    await bring();

    expect(await findPublic('incident0008')).toMatchObject({
      ...{ state: 'in_progress', startedAtMs: Date.parse('2026-12-30T15:44:48.628Z') },
      components: [{ componentId: 'component002', status: 'under_maintenance' }],
    });
    expect(await findPublic('incident0009')).toMatchObject({
      ...{ state: 'verifying', monitoringAtMs: Date.parse('2026-12-30T16:15:18.066Z') },
      components: [{ componentId: 'component004', status: 'operational' }],
    });
    expect(await findPublic('incident0003')).toMatchObject({
      ...{ state: 'completed', resolvedAtMs: Date.parse('2026-12-30T16:20:02.594Z') },
      scheduledForMs: Date.parse('2026-12-16T16:19:51.680Z'),
    });
    // At Statuspage a cancelled one is completed before it could begin.
    expect(await findPublic('incident0004')).toMatchObject({
      ...{ state: 'cancelled', resolvedAtMs: Date.parse('2026-12-30T16:20:01.288Z') },
    });

    // Typed in afterwards, it never kept its component from working.
    const { reader } = world.access.server.store;
    const claims = await reader.readAll<object>({
      sql: "SELECT * FROM componentClaim WHERE claimedBy IN ('incident0003', 'incident0004')",
      values: [],
    });
    expect(claims).toEqual([]);
  });

  it('ends what was going on, and gives its components back', async () => {
    const at = '2026-12-31T08:00:00Z';
    await bring(
      readAccountWith({ component001: 'under_maintenance' }, [
        describeWork({
          ...{ id: 'work00000000', status: 'in_progress' },
          ...{ scheduled_for: at, scheduled_until: '2026-12-31T12:00:00Z' },
          said: [
            ['scheduled', '2026-12-20T08:00:00Z'],
            ['in_progress', at, ['component001', 'operational', 'under_maintenance']],
          ],
        }),
      ]),
    );
    expect((await world.findPublicComponent('component001')).shownStatus).toBe('under_maintenance');

    goTo('2026-12-31T12:00:30Z');
    expect(await runMinute()).toEqual([]);

    expect((await findPublic('work00000000')).state).toBe('completed');
    expect((await world.findPublicComponent('component001')).shownStatus).toBe('operational');
  });

  it('starts nothing that Statuspage would not have started', async () => {
    await bring(
      readAccountWith({}, [
        {
          ...{ id: 'work00000000', status: 'scheduled' },
          ...{ scheduled_for: '2026-12-31T12:00:00Z', scheduled_until: '2026-12-31T13:00:00Z' },
          said: [
            ['scheduled', '2026-12-20T08:00:00Z', ['component001', 'operational', 'operational']],
          ],
        },
      ]),
    );

    goTo('2026-12-31T14:00:00Z');
    expect(await runMinute()).toEqual([]);

    expect((await findPublic('work00000000')).state).toBe('scheduled');
  });

  it('names a maintenance whose postmortem has no place here', async () => {
    const problems = await bring(
      readAccountWith({}, [
        describeWork({
          ...{ id: 'work00000000', name: 'Router change', status: 'completed' },
          ...{ scheduled_for: '2026-12-01T08:00:00Z', scheduled_until: '2026-12-01T09:00:00Z' },
          ...{ postmortem_body: 'Why.', postmortem_published_at: '2026-12-02T00:00:00Z' },
          said: [['completed', '2026-12-01T09:00:00Z']],
        }),
      ]),
    );

    expect(problems).toMatchObject([{ name: 'Router change' }]);
  });
});
