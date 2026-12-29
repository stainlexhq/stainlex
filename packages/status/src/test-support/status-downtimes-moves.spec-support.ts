import { expect, it } from 'vitest';

import { ChangeActorKind } from '../enums/change-actor-kind.enum.js';
import type { IncidentState } from '../enums/incident-state.enum.js';
import type { IStatusContentServices } from '../interfaces/i-status-content-services.js';
import { describeRequest, openComponentServers } from './status-components-fixture.spec-support.js';
import {
  describeDowntime,
  goTo,
  hour,
  requireDowntimeRead,
} from './status-downtimes-fixture.spec-support.js';
import { expectRefused, requestAs } from './status-incidents-fixture.spec-support.js';
import { type IStatusStoreDatabases, readEverything } from './status-store-fixture.spec-support.js';

type State = `${IncidentState}`;

/** Which of the two automatic steps are on. */
interface ISwitches {
  isStartAutomatic: boolean;
  isEndAutomatic: boolean;
}

/** Every state a downtime is asked to go to, some of an incident among them. */
const everyState: readonly State[] = [
  ...(['scheduled', 'in_progress', 'verifying', 'completed', 'cancelled'] as const),
  ...(['draft', 'investigating', 'resolved'] as const),
];

const anyone = 'member token emergency';

/** Appendix 2 §I, written out by hand: who may make each move. Any move not listed is refused. */
const allowedMoves: Readonly<Record<string, string>> = {
  'new > scheduled': `${anyone} import`,
  'new > in_progress': `${anyone} import`,
  'new > verifying': 'import',
  'new > completed': 'import',
  'scheduled > scheduled': anyone,
  'scheduled > in_progress': anyone,
  'scheduled > cancelled': anyone,
  'in_progress > in_progress': anyone,
  'in_progress > verifying': 'member token',
  'in_progress > completed': anyone,
  'in_progress > cancelled': anyone,
  'verifying > verifying': anyone,
  'verifying > completed': anyone,
  'verifying > cancelled': anyone,
};

/** @returns the moves the clock may make: none that a person has switched off. */
function listClockMoves({ isStartAutomatic, isEndAutomatic }: ISwitches): string[] {
  return [
    ...(isStartAutomatic ? ['scheduled > in_progress'] : []),
    ...(isEndAutomatic ? ['in_progress > completed', 'verifying > completed'] : []),
    ...(isEndAutomatic && !isStartAutomatic ? ['scheduled > completed'] : []),
  ];
}

/** The states a new downtime goes through to be in each state. */
const waysTo: Readonly<Record<string, readonly State[]>> = {
  scheduled: [],
  in_progress: ['in_progress'],
  verifying: ['in_progress', 'verifying'],
  completed: ['in_progress', 'completed'],
  cancelled: ['cancelled'],
};

/** Brings a new downtime into a state and gives its id. */
async function bringTo(
  { downtimes }: IStatusContentServices,
  state: string,
  key: string,
  switches: Partial<ISwitches> = {},
): Promise<string> {
  const { target } = await downtimes.open(
    describeRequest(`${key} open`),
    describeDowntime(switches),
  );
  for (const next of waysTo[state] ?? []) {
    await downtimes.update(describeRequest(`${key} ${next}`), target.id, goTo(next));
  }
  return target.id;
}

/** Tries one move of a new downtime, and says whether it was made. */
async function tryMove(
  content: IStatusContentServices,
  [from, to]: readonly [string, State],
  maker: ChangeActorKind,
  switches: ISwitches,
): Promise<boolean> {
  const key = `${from} ${to} ${maker} ${JSON.stringify(switches)}`;
  const request = requestAs(maker, key);
  const opening = describeDowntime({ ...switches, state: to as IncidentState });
  const id = from === 'new' ? '' : await bringTo(content, from, key, switches);
  const [result] = await Promise.allSettled([
    from === 'new'
      ? content.downtimes.open(request, opening)
      : content.downtimes.update(request, id, goTo(to)),
  ]);
  if (result.status === 'fulfilled') return true;
  expect(result.reason).toMatchObject({ refusal: 'moveNotAllowed' });
  return false;
}

/** Tries every move by every maker with the switches as given. */
async function tryEveryMove(content: IStatusContentServices, switches: ISwitches): Promise<void> {
  const clockMoves = listClockMoves(switches);
  for (const from of ['new', ...Object.keys(waysTo)]) {
    for (const to of everyState) {
      const move = `${from} > ${to}`;
      const makers = (allowedMoves[move] ?? '').split(' ');
      if (clockMoves.includes(move)) makers.push('clock');
      for (const maker of Object.values(ChangeActorKind)) {
        const isMade = await tryMove(content, [from, to], maker, switches);
        const message = `${move} by ${maker} with ${JSON.stringify(switches)}`;
        expect(isMade, message).toBe(makers.includes(maker));
      }
    }
  }
}

/** The tests of the whole table. */
function defineTableTests(databases: IStatusStoreDatabases): void {
  it('refuses every downtime move that is not in the table', async () => {
    for (const isStartAutomatic of [true, false]) {
      for (const isEndAutomatic of [true, false]) {
        const { firstContent } = await openComponentServers(databases);
        await tryEveryMove(firstContent, { isStartAutomatic, isEndAutomatic });
      }
    }
  });

  it('changes nothing about a downtime that is completed or cancelled', async () => {
    const { first, firstContent } = await openComponentServers(databases);
    const { downtimes, incidents } = firstContent;
    for (const state of ['completed', 'cancelled']) {
      const id = await bringTo(firstContent, state, state);
      const before = await readEverything(first);
      const request = describeRequest('x');

      await expectRefused([
        ['moveNotAllowed', downtimes.change(request, id, { scheduledUntil: hour(9) })],
        ['moveNotAllowed', downtimes.change(request, id, { name: 'New' })],
        ['moveNotAllowed', downtimes.update(request, id, { message: 'More.' })],
        ['Status/TargetMissing', incidents.delete(request, id)],
      ]);

      expect(await readEverything(first)).toEqual(before);
    }
  });
}

/** The test of updates that come late, as those written without the admin do. */
function defineLateTests(databases: IStatusStoreDatabases): void {
  it('puts a late start in its place, and refuses a late end before what happened since', async () => {
    const { firstClock, firstContent } = await openComponentServers(databases);
    const { downtimes } = firstContent;
    const id = await bringTo(firstContent, 'scheduled', 'd');
    firstClock.nowMs = hour(4);
    const start = goTo('in_progress', { displayAt: hour(2) });
    await downtimes.update(requestAs('emergency', 's'), id, start);
    expect(await requireDowntimeRead(firstContent, id)).toMatchObject({
      ...{ state: 'in_progress', startedAt: hour(2), createdAt: hour(0) },
    });
    await downtimes.update(describeRequest('m'), id, { message: 'Still working.' });
    const request = requestAs('emergency', 'x');
    const end = (state: State, displayAt: number): Promise<unknown> =>
      downtimes.update(request, id, goTo(state, { displayAt }));

    await expectRefused([
      ['moveNotAllowed', end('cancelled', hour(1))],
      ['moveNotAllowed', end('completed', hour(3))],
      ['timeInFuture', end('completed', hour(5))],
      ['timeOutOfOrder', end('completed', hour(-1))],
    ]);
  });

  it('gives a late step of the clock the time of the last update, and nobody else', async () => {
    const { firstClock, firstContent } = await openComponentServers(databases);
    const { downtimes } = firstContent;
    const id = await bringTo(firstContent, 'scheduled', 'd');
    firstClock.nowMs = hour(3);
    await downtimes.update(describeRequest('m'), id, { message: 'We begin late.' });
    firstClock.nowMs = hour(4);
    const start = goTo('in_progress', { displayAt: hour(2) });
    await expectRefused([
      ['moveNotAllowed', downtimes.update(requestAs('emergency', 'x'), id, start)],
    ]);

    await downtimes.update(requestAs('clock', 's'), id, start);

    const { state, startedAt, updates } = await requireDowntimeRead(firstContent, id);
    expect([state, startedAt, updates.at(-1)?.state]).toEqual([
      ...['in_progress', hour(3), 'in_progress'],
    ]);
  });
}

/**
 * The tests of the moves of a planned downtime (F50, SP-53; appendix 2 §I).
 *
 * @param databases - opens the adapter's databases.
 */
export function defineDowntimeMoveTests(databases: IStatusStoreDatabases): void {
  defineTableTests(databases);
  defineLateTests(databases);
}
