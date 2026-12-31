import { expect, it } from 'vitest';

import type { IDowntime } from '../interfaces/i-downtime.js';
import type { IStatusContentServices } from '../interfaces/i-status-content-services.js';
import {
  buildClockwork,
  byHand,
  type IClockServers,
  openClockServers,
  setSignal,
} from './status-clock-fixture.spec-support.js';
import { describeRequest, writeIncident } from './status-components-fixture.spec-support.js';
import {
  goTo,
  hour,
  planDowntime,
  requireDowntimeRead,
} from './status-downtimes-fixture.spec-support.js';
import {
  interruptBeforeBatch,
  type IStatusStoreDatabases,
  readRevision,
} from './status-store-fixture.spec-support.js';

const minuteMs = 60_000;

/** @returns the state of each update, with the hour from the clocks' start that it shows. */
function listMoves({ updates }: IDowntime): Array<[string, number]> {
  return updates.map(({ state, displayAt }) => [state, (displayAt - hour(0)) / 3_600_000]);
}

/** Sets both clocks. */
function setClocks({ firstClock, secondClock }: IClockServers, nowMs: number): void {
  firstClock.nowMs = nowMs;
  secondClock.nowMs = nowMs;
}

/** @returns what the page shows for the component. */
async function readShownStatus({
  components,
}: IStatusContentServices): Promise<string | undefined> {
  return (await components.list('page'))[0]?.shownStatus;
}

/** What a person does in the moment between the decision of the clock and its write. */
type PersonDeed = (content: IStatusContentServices, id: string) => Promise<unknown>;

const extend: PersonDeed = ({ downtimes }, id) =>
  downtimes.change(describeRequest('extend'), id, { scheduledUntil: hour(5) });
const cancel: PersonDeed = ({ downtimes }, id) =>
  downtimes.update(describeRequest('cancel'), id, goTo('cancelled'));
const startNow: PersonDeed = ({ downtimes }, id) =>
  downtimes.update(describeRequest('start'), id, goTo('in_progress'));
const switchOff: PersonDeed = ({ downtimes }, id) =>
  downtimes.change(describeRequest('switch'), id, byHand.end);

/** The test of a downtime whose step is on record, though it is not where the step leads. */
function defineSteppedBackTest(databases: IStatusStoreDatabases): void {
  it('stops at a downtime that a step does not move, and names it (task 1805)', async () => {
    const servers = await openClockServers(databases);
    const { first, firstClockwork, firstContent, gate } = servers;
    const id = await planDowntime(firstContent, { scheduledFor: hour(1), scheduledUntil: hour(9) });
    setClocks(servers, hour(2));
    expect(await firstClockwork.timeSteps.takeDueSteps('page')).toEqual([]);
    await writeIncident(first, 'set back', [
      { sql: "UPDATE incident SET state = 'scheduled' WHERE id = ?1", values: [id] },
      {
        sql: "DELETE FROM incidentUpdate WHERE incidentId = ?1 AND state <> 'scheduled'",
        values: [id],
      },
    ]);
    // Nothing else could end a loop that never waits.
    let askedCount = 0;
    gate.isCaughtUp = (): Promise<boolean> => {
      askedCount += 1;
      if (askedCount > 9) throw new Error('It goes round and round.');
      return Promise.resolve(true);
    };

    expect(await firstClockwork.timeSteps.takeDueSteps('page')).toEqual([id]);
  });
}

/** The test of the usual course. */
function defineClockTimeTests(databases: IStatusStoreDatabases): void {
  it('starts and ends downtime at its times, once for two servers', async () => {
    const servers = await openClockServers(databases);
    const { firstClockwork, secondClockwork, firstContent, componentId } = servers;
    const id = await planDowntime(firstContent, { componentIds: [componentId] });
    const tick = (nowMs: number): Promise<unknown> => {
      setClocks(servers, nowMs);
      return Promise.all(
        [firstClockwork, secondClockwork].map((one) => one.timeSteps.takeDueSteps('page')),
      );
    };

    await tick(hour(2) - 1);
    expect((await requireDowntimeRead(firstContent, id)).state).toBe('scheduled');
    await tick(hour(2) + 40_000);
    expect(await readShownStatus(firstContent)).toBe('under_maintenance');
    await tick(hour(3) + 40_000);

    const downtime = await requireDowntimeRead(firstContent, id);
    expect(listMoves(downtime)).toEqual([
      ['scheduled', 0],
      ['in_progress', 2],
      ['completed', 3],
    ]);
    expect(downtime.updates.slice(1).map(({ body }) => body)).toEqual([
      'The maintenance has begun.',
      'The maintenance is finished.',
    ]);
    expect(await readShownStatus(firstContent)).toBe('operational');
  });
}

/** The tests of what comes first just before a write. */
function defineClockOvertakenTests(databases: IStatusStoreDatabases): void {
  it.each<[string, number, PersonDeed, Array<[string, number]>]>([
    [
      'more time',
      3,
      extend,
      [
        ['scheduled', 0],
        ['in_progress', 2],
      ],
    ],
    [
      'a cancellation',
      2,
      cancel,
      [
        ['scheduled', 0],
        ['cancelled', 2],
      ],
    ],
    [
      'a start by hand',
      2,
      startNow,
      [
        ['scheduled', 0],
        ['in_progress', 2],
      ],
    ],
    [
      'an end switched off',
      3,
      switchOff,
      [
        ['scheduled', 0],
        ['in_progress', 2],
      ],
    ],
  ])('lets %s win that comes just before the write', async (_, atHour, deed, moves) => {
    const servers = await openClockServers(databases);
    const { firstClockwork, firstContent, secondContent, gate, database, firstClock } = servers;
    const id = await planDowntime(firstContent);
    if (atHour === 3) {
      setClocks(servers, hour(2));
      await firstClockwork.timeSteps.takeDueSteps('page');
    }
    setClocks(servers, hour(atHour));
    let batchCount = 0;
    const interrupted = interruptBeforeBatch(database, async () => {
      batchCount += 1;
      if (batchCount === 1) await deed(secondContent, id);
    });

    await buildClockwork(interrupted, firstClock, gate).timeSteps.takeDueSteps('page');

    expect(batchCount).toBeGreaterThan(0);
    expect(listMoves(await requireDowntimeRead(firstContent, id))).toEqual(moves);
  });
}

/** The test of checks that begin to fail just before a write. */
function defineClockCheckTests(databases: IStatusStoreDatabases): void {
  it('does not end over checks that begin to fail just before the write', async () => {
    const servers = await openClockServers(databases);
    const { firstClockwork, firstContent, gate, database, firstClock, second, componentId } =
      servers;
    const id = await planDowntime(firstContent, { componentIds: [componentId] });
    setClocks(servers, hour(2));
    await firstClockwork.timeSteps.takeDueSteps('page');
    setClocks(servers, hour(3));
    const interrupted = interruptBeforeBatch(database, () =>
      second.outsideWrites.write([setSignal(componentId, 'failing')]),
    );

    await buildClockwork(interrupted, firstClock, gate).timeSteps.takeDueSteps('page');

    expect((await requireDowntimeRead(firstContent, id)).state).toBe('in_progress');
  });
}

/** The tests of the end that does not come as planned. */
function defineClockEndTests(databases: IStatusStoreDatabases): void {
  it('goes on after checks that failed, at the time it ends', async () => {
    const servers = await openClockServers(databases);
    const { firstClockwork, firstContent, first, componentId } = servers;
    const id = await planDowntime(firstContent, { componentIds: [componentId] });
    await first.outsideWrites.write([setSignal(componentId, 'failing')]);
    setClocks(servers, hour(3));
    await firstClockwork.timeSteps.takeDueSteps('page');
    await first.outsideWrites.write([setSignal(componentId, 'passing')]);
    setClocks(servers, hour(3.5));
    await firstClockwork.timeSteps.takeDueSteps('page');

    const moves = listMoves(await requireDowntimeRead(firstContent, id));
    expect(moves).toEqual([
      ['scheduled', 0],
      ['in_progress', 2],
      ['completed', 3.5],
    ]);
  });

  it('leaves downtime alone that somebody started after its planned end, until its new end', async () => {
    const servers = await openClockServers(databases);
    const { firstClockwork, firstContent, gate } = servers;
    const id = await planDowntime(firstContent);
    gate.isOpen = false;
    setClocks(servers, hour(4));
    await firstClockwork.timeSteps.takeDueSteps('page');
    await startNow(firstContent, id);
    gate.isOpen = true;

    await firstClockwork.timeSteps.takeDueSteps('page');
    expect((await requireDowntimeRead(firstContent, id)).state).toBe('in_progress');
    await extend(firstContent, id);
    setClocks(servers, hour(5));
    await firstClockwork.timeSteps.takeDueSteps('page');

    const moves = listMoves(await requireDowntimeRead(firstContent, id));
    expect(moves).toEqual([
      ['scheduled', 0],
      ['in_progress', 4],
      ['completed', 5],
    ]);
  });
}

/** The tests of what nobody saw, of quiet minutes and of trouble. */
function defineClockTroubleTests(databases: IStatusStoreDatabases): void {
  it('says only what is known of steps that nobody saw', async () => {
    const servers = await openClockServers(databases);
    const { firstClockwork, firstContent } = servers;
    const id = await planDowntime(firstContent);
    setClocks(servers, hour(3) + 15 * minuteMs + 1);

    await firstClockwork.timeSteps.takeDueSteps('page');

    const { updates } = await requireDowntimeRead(firstContent, id);
    expect(updates.slice(1).map(({ body }) => body)).toEqual([
      'The planned start of this maintenance has passed.',
      'The planned time for this maintenance is over.',
    ]);
  });

  it('writes nothing in a quiet minute, and only once that an end waits', async () => {
    const servers = await openClockServers(databases);
    const { firstClockwork, firstContent, first, componentId } = servers;
    await planDowntime(firstContent, { componentIds: [componentId] });
    await first.outsideWrites.write([setSignal(componentId, 'failing')]);
    setClocks(servers, hour(3));
    await firstClockwork.timeSteps.takeDueSteps('page');
    const revision = await readRevision(first);

    await firstClockwork.timeSteps.takeDueSteps('page');

    expect(await readRevision(first)).toBe(revision);
  });

  it('starts the others when one of them cannot be started', async () => {
    const servers = await openClockServers(databases);
    const { firstClockwork, firstContent, database } = servers;
    const broken = await planDowntime(firstContent, { name: 'Broken', scheduledFor: hour(1) });
    const id = await planDowntime(firstContent);
    await database.writeBatch([
      {
        sql: `CREATE TRIGGER brokenDowntime BEFORE UPDATE ON incident WHEN NEW.id = '${broken}'
  BEGIN SELECT RAISE(ABORT, 'broken'); END`,
        values: [],
      },
    ]);
    setClocks(servers, hour(2));

    await expect(firstClockwork.timeSteps.takeDueSteps('page')).rejects.toThrow();

    expect((await requireDowntimeRead(firstContent, id)).state).toBe('in_progress');
  });
}

/** The tests of the steps one by one. */
export function defineClockStepTests(databases: IStatusStoreDatabases): void {
  defineSteppedBackTest(databases);
  defineClockTimeTests(databases);
  defineClockOvertakenTests(databases);
  defineClockCheckTests(databases);
  defineClockEndTests(databases);
  defineClockTroubleTests(databases);
}
