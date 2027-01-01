import { expect, it } from 'vitest';

import { ChangeActorKind } from '../enums/change-actor-kind.enum.js';
import { IncidentState } from '../enums/incident-state.enum.js';
import { SignalState } from '../enums/signal-state.enum.js';
import type { IDowntimeOpening } from '../interfaces/i-downtime-opening.js';
import { NoticeAudienceService } from '../services/notice-audience.service.js';
import { describeRequest } from './status-components-fixture.spec-support.js';
import { describeSignal, follow } from './status-drafts-steps.spec-support.js';
import { type IStatusStoreDatabases, startMs } from './status-store-fixture.spec-support.js';
import {
  addPerson,
  type ITellingServers,
  type ITestPerson,
  minuteMs,
  openTellingServers,
  publishAll,
  requestOf,
  toId,
} from './status-telling-fixture.spec-support.js';

/** Opens servers with a subscriber of the page. */
async function openWithPerson(databases: IStatusStoreDatabases): Promise<ITellingServers> {
  const servers = await openTellingServers(databases);
  await addPerson(servers, 'ada');
  return servers;
}

/** Plans one hour of downtime that starts so many minutes after the start of the test. */
async function planAt(
  { componentId, firstContent }: ITellingServers,
  startMinute: number,
  parts: Partial<IDowntimeOpening> = {},
): Promise<string> {
  const id = toId('plan');
  await firstContent.downtimes.open(describeRequest('plan'), {
    ...{ id, name: 'Upgrade', message: 'Planned.', componentIds: [componentId] },
    scheduledFor: startMs + startMinute * minuteMs,
    scheduledUntil: startMs + (startMinute + 60) * minuteMs,
    ...parts,
  });
  return id;
}

/** Lets a server work at a minute as its tick does: the steps, the reminders, then whatever may go. */
async function tickAt(servers: ITellingServers, minute: number): Promise<void> {
  const { database, firstClock, firstClockwork } = servers;
  firstClock.nowMs = startMs + minute * minuteMs;
  await firstClockwork.timeSteps.takeDueSteps('page');
  await firstClockwork.downtimeReminders.remindDue('page');
  await publishAll(database);
  await firstClockwork.noticeRelease.releaseDue('page');
}

/** Lets a server work each minute from one to another. */
async function tickEach(servers: ITellingServers, from: number, to: number): Promise<void> {
  for (let minute = from; minute <= to; minute += 1) await tickAt(servers, minute);
}

/** @returns what people were told, and in which minute: the state of the update, or `reminder`. */
async function readTold({ first }: ITellingServers): Promise<string[]> {
  const rows = await first.reader.readAll<{ line: string }>({
    sql: `SELECT COALESCE(incidentUpdate.state, notice.kind) || ' at ' || CAST((notice.fannedOutAt - ?1) / ${String(minuteMs)} AS INTEGER) AS line
  FROM delivery JOIN notice ON notice.id = noticeId LEFT JOIN incidentUpdate ON incidentUpdate.id = occasion
  ORDER BY notice.fannedOutAt, line`,
    values: [startMs],
  });
  return rows.map(({ line }) => line);
}

/** The tests of when the clock tells people of downtime. */
function defineReminderTests(databases: IStatusStoreDatabases): void {
  it('reminds an hour before, and tells of the start and the end', async () => {
    const servers = await openWithPerson(databases);
    await planAt(servers, 120);
    await tickEach(servers, 0, 181);
    const all = ['scheduled at 0', 'reminder at 60', 'in_progress at 120', 'completed at 180'];
    expect(await readTold(servers)).toEqual(all);
  });

  it('sends one message, not two, for downtime 40 minutes ahead', async () => {
    const servers = await openWithPerson(databases);
    await planAt(servers, 40);
    await tickEach(servers, 0, 39);
    expect(await readTold(servers)).toEqual(['scheduled at 0']);
  });

  it('sends one message, not two, for downtime 50 and 119 minutes ahead, whose hour before is to come or just over', async () => {
    for (const startMinute of [50, 119]) {
      const servers = await openWithPerson(databases);
      await planAt(servers, startMinute);
      await tickEach(servers, 0, startMinute - 1);
      expect(await readTold(servers)).toEqual(['scheduled at 0']);
    }
  });

  it('sends one message, not two, for downtime that was moved close', async () => {
    const servers = await openWithPerson(databases);
    const id = await planAt(servers, 600);
    await tickAt(servers, 0);
    servers.firstClock.nowMs = startMs + 200 * minuteMs;
    await servers.firstContent.downtimes.change(describeRequest('move'), id, {
      ...{ scheduledFor: startMs + 265 * minuteMs, message: 'It is earlier.' },
    });
    await tickEach(servers, 200, 264);
    expect(await readTold(servers)).toEqual(['scheduled at 0', 'scheduled at 200']);
  });
}

/** The tests of a reminder that comes late, or of what has changed since. */
function defineLateReminderTests(databases: IStatusStoreDatabases): void {
  it('sends no reminder that is 15 minutes late', async () => {
    for (const [late, expected] of [
      [14, ['scheduled at 0', 'reminder at 74']],
      [16, ['scheduled at 0']],
    ] as const) {
      const servers = await openWithPerson(databases);
      await planAt(servers, 120);
      await tickAt(servers, 0);
      await tickAt(servers, 60 + late);
      expect(await readTold(servers), String(late)).toEqual(expected);
    }
  });

  it('drops a reminder that had to wait for more than 15 minutes, and one of downtime that was cancelled or moved', async () => {
    const changes = [
      {},
      { state: IncidentState.cancelled },
      { scheduledFor: startMs + 130 * minuteMs, isTellingWanted: false },
    ];
    for (const [place, change] of changes.entries()) {
      const servers = await openWithPerson(databases);
      const id = await planAt(servers, 120);
      await tickAt(servers, 0);
      servers.firstClock.nowMs = startMs + 60 * minuteMs;
      await servers.firstClockwork.downtimeReminders.remindDue('page');
      if (place > 0) {
        const request = describeRequest(`change ${String(place)}`);
        const said = { ...change, isTellingWanted: false };
        await servers.firstContent.downtimes.change(request, id, said);
      }
      servers.firstClock.nowMs = startMs + (place > 0 ? 61 : 76) * minuteMs;
      await publishAll(servers.database);
      await servers.firstClockwork.noticeRelease.releaseDue('page');
      expect(await readTold(servers), String(place)).toEqual(['scheduled at 0']);
    }
  });

  it('reminds once with two servers, and not before the catch-up', async () => {
    const servers = await openWithPerson(databases);
    const { first, firstClock, firstClockwork, gate, secondClock, secondClockwork } = servers;
    await planAt(servers, 120);
    await tickAt(servers, 0);
    [firstClock.nowMs, secondClock.nowMs] = [startMs + 60 * minuteMs, startMs + 60 * minuteMs];
    const both = [firstClockwork, secondClockwork];
    const remind = (): Promise<void[]> =>
      Promise.all(both.map(({ downtimeReminders }) => downtimeReminders.remindDue('page')));
    const count = "SELECT occasion FROM notice WHERE kind = 'reminder'";
    gate.isOpen = false;
    await remind();
    expect(await first.reader.readAll({ sql: count, values: [] })).toEqual([]);
    gate.isOpen = true;
    await remind();
    expect(await first.reader.readAll({ sql: count, values: [] })).toEqual([
      { occasion: String(startMs + 60 * minuteMs) },
    ]);
  });
}

/** The tests of the switches of a downtime, and of steps that come late. */
function defineSwitchTests(databases: IStatusStoreDatabases): void {
  it('tells of downtime only what its switches say', async () => {
    const cases = [
      [{ isReminding: false }, ['scheduled at 0', 'in_progress at 120', 'completed at 180']],
      [{ isTellingStart: false }, ['scheduled at 0', 'reminder at 60', 'completed at 180']],
      [{ isTellingEnd: false }, ['scheduled at 0', 'reminder at 60', 'in_progress at 120']],
      [{ isTellingWanted: false }, ['reminder at 60', 'in_progress at 120', 'completed at 180']],
    ] as const;
    for (const [parts, expected] of cases) {
      const servers = await openWithPerson(databases);
      await planAt(servers, 120, parts);
      for (const minute of [0, 60, 120, 180]) await tickAt(servers, minute);
      expect(await readTold(servers)).toEqual(expected);
    }
  });

  it('tells nobody of a step that is more than 15 minutes late', async () => {
    const servers = await openWithPerson(databases);
    await planAt(servers, 120);
    for (const minute of [0, 60, 136, 195]) await tickAt(servers, minute);
    expect(await readTold(servers)).toEqual([
      'scheduled at 0',
      'reminder at 60',
      'completed at 195',
    ]);
  });

  it('keeps the switches through a change of something else', async () => {
    const servers = await openWithPerson(databases);
    const id = await planAt(servers, 120, { isReminding: false, isTellingEnd: false });
    await servers.firstContent.downtimes.change(describeRequest('name'), id, { name: 'Other' });
    const downtime = await servers.firstContent.downtimes.read('page', id);
    expect(downtime?.steps.telling).toEqual({
      ...{ isReminding: false, isTellingStart: true, isTellingEnd: false },
    });
  });
}

/** Lets a component fail and work again, and gives what people were told. */
async function playOutage(
  servers: ITellingServers,
  isAutomaticTold: boolean,
  between: (servers: ITellingServers) => Promise<void> = () => Promise.resolve(),
): Promise<string[]> {
  const { componentId, firstClockwork, secondContent } = servers;
  const request = describeRequest(`tell ${String(isAutomaticTold)}`);
  const switches = { isAutomatic: true, isAutomaticTold };
  await secondContent.components.change(request, componentId, switches);
  await follow(servers, [describeSignal(componentId)], 3);
  await publishAll(servers.database);
  await firstClockwork.noticeRelease.releaseDue('page');
  await between(servers);
  const passing = { state: SignalState.passing, failingSince: null, status: null };
  await follow(
    servers,
    [describeSignal(componentId, { ...passing, passingSince: startMs + 5 * minuteMs })],
    15,
  );
  await publishAll(servers.database);
  await firstClockwork.noticeRelease.releaseDue('page');
  return readTold(servers);
}

/** The tests of the second switch of a component. */
function defineAutomaticTellingTests(databases: IStatusStoreDatabases): void {
  it('tells of an automatic incident only with the second switch on', async () => {
    expect(await playOutage(await openWithPerson(databases), false)).toEqual([]);
    const told = ['investigating at 3', 'resolved at 15'];
    expect(await playOutage(await openWithPerson(databases), true)).toEqual(told);
  });

  it('tells of the end whoever heard of the beginning, though the switch was turned meanwhile', async () => {
    const turn =
      (isAutomaticTold: boolean) =>
      async ({ componentId, secondContent }: ITellingServers): Promise<void> => {
        const request = describeRequest('turn');
        await secondContent.components.change(request, componentId, { isAutomaticTold });
      };
    const heard = await playOutage(await openWithPerson(databases), true, turn(false));
    expect(heard).toEqual(['investigating at 3', 'resolved at 15']);
    expect(await playOutage(await openWithPerson(databases), false, turn(true))).toEqual([]);
  });

  it('tells nobody of an incident that comes back once a component may not tell any more', async () => {
    for (const isStillTold of [true, false]) {
      const servers = await openWithPerson(databases);
      const { componentId, firstClockwork, secondContent } = servers;
      const heard = await playOutage(servers, true);
      const request = describeRequest('turn');
      await secondContent.components.change(request, componentId, { isAutomaticTold: isStillTold });
      const failingSince = startMs + 20 * minuteMs;
      await follow(servers, [describeSignal(componentId, { failingSince })], 23);
      await publishAll(servers.database);
      await firstClockwork.noticeRelease.releaseDue('page');
      const back = isStillTold ? ['investigating at 23'] : [];
      expect(await readTold(servers)).toEqual([...heard, ...back]);
    }
  });

  it('tells of an incident of two components only when both may', async () => {
    for (const isOtherTold of [false, true]) {
      const servers = await openWithPerson(databases);
      const { componentId, otherComponentId, secondContent } = servers;
      for (const [id, isAutomaticTold] of [
        [componentId, true],
        [otherComponentId, isOtherTold],
      ] as const) {
        const switches = { isAutomatic: true, isAutomaticTold };
        await secondContent.components.change(describeRequest(`switch ${id}`), id, switches);
      }
      await follow(servers, [describeSignal(componentId), describeSignal(otherComponentId)]);
      await publishAll(servers.database);
      await servers.firstClockwork.noticeRelease.releaseDue('page');
      expect(await readTold(servers)).toEqual(isOtherTold ? ['investigating at 3'] : []);
    }
  });
}

/** The tests of who is counted before anybody is told. */
function defineCountTests(databases: IStatusStoreDatabases): void {
  it('counts before the press exactly those who are told after it', async () => {
    const servers = await openTellingServers(databases);
    const { componentId, otherComponentId, first, firstContent } = servers;
    const people: ReadonlyArray<readonly [string, ITestPerson]> = [
      ['whole', {}],
      ['both', { componentIds: [componentId, otherComponentId] }],
      ['one', { componentIds: [componentId] }],
      ['other', { componentIds: [otherComponentId] }],
      ['new', { state: 'unconfirmed' }],
      ['aside', { state: 'quarantined' }],
      ['hook', { channel: 'webhook' }],
    ];
    for (const [id, person] of people) await addPerson(servers, id, person);
    const audiences = new NoticeAudienceService();
    const read = async (ids: readonly string[]): Promise<number | undefined> => {
      const statement = audiences.toCount('page', ids);
      return (await first.reader.readAll<{ count: number }>(statement))[0]?.count;
    };
    expect(await read([])).toBe(1);
    expect(await read([otherComponentId])).toBe(3);
    expect(await read([componentId, otherComponentId])).toBe(4);

    await firstContent.incidents.open(requestOf(ChangeActorKind.member, 'open'), {
      ...{ state: IncidentState.investigating, name: 'Trouble', message: 'We look.' },
      components: [{ id: componentId, status: 'major_outage' as never }],
    });
    await publishAll(servers.database);
    await servers.firstClockwork.noticeRelease.releaseDue('page');
    const rows = await first.reader.readAll({ sql: 'SELECT 1 FROM delivery', values: [] });
    expect(rows).toHaveLength((await read([componentId])) ?? -1);
  });
}

/**
 * The tests of what each flow tells people: downtime, and incidents without a person (F50, task 1796; design part 2 §6.6 and
 * §8.2).
 *
 * @param databases - opens the adapter's databases.
 */
export function defineTellingFlowTests(databases: IStatusStoreDatabases): void {
  defineReminderTests(databases);
  defineLateReminderTests(databases);
  defineSwitchTests(databases);
  defineAutomaticTellingTests(databases);
  defineCountTests(databases);
}
