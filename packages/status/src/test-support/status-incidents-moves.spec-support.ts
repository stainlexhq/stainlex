import { expect, it } from 'vitest';

import { ChangeActorKind } from '../enums/change-actor-kind.enum.js';
import type { IncidentState } from '../enums/incident-state.enum.js';
import type { IStatusContentServices } from '../interfaces/i-status-content-services.js';
import {
  createComponents,
  describeRequest,
  openComponentServers,
  readComponent,
} from './status-components-fixture.spec-support.js';
import {
  countRows,
  describeOpening,
  requestAs,
  requireRead,
  say,
} from './status-incidents-fixture.spec-support.js';
import { createStatusContentServices } from '../status-content.module.js';
import { createStatusStore } from '../status-store.module.js';
import {
  CountingRandom,
  interruptBeforeBatch,
  type IStatusStoreDatabases,
  readEverything,
  startMs,
} from './status-store-fixture.spec-support.js';

type State = `${IncidentState}`;

/** Every state an incident is asked to go to, some of downtime among them. */
const everyState: readonly State[] = [
  ...(['draft', 'withdrawn', 'dismissed', 'investigating', 'identified'] as const),
  ...(['monitoring', 'resolved', 'scheduled', 'in_progress', 'completed'] as const),
];

const people = 'member token';

/**
 * Appendix 2 §I, written out by hand: who may make each move. `monitor` stands for "signal" on an incident no person has
 * touched, within 30 minutes. Any move not listed is refused.
 */
const allowedMoves: Readonly<Record<string, string>> = {
  'new > draft': 'monitor',
  'new > investigating': `${people} emergency monitor`,
  'new > identified': `${people} emergency monitor`,
  'new > monitoring': `${people} emergency monitor`,
  'new > resolved': `${people} import`,
  'draft > draft': `${people} monitor`,
  'draft > investigating': people,
  'draft > identified': people,
  'draft > monitoring': people,
  'draft > resolved': people,
  'draft > dismissed': people,
  'draft > withdrawn': 'monitor',
  'withdrawn > draft': 'monitor',
  'withdrawn > resolved': 'member',
  ...Object.fromEntries(
    ['investigating', 'identified', 'monitoring'].flatMap((from) => [
      [`${from} > investigating`, `${people} emergency`],
      [`${from} > identified`, `${people} emergency`],
      [`${from} > monitoring`, `${people} emergency`],
      [`${from} > resolved`, `${people} emergency monitor`],
    ]),
  ),
  'resolved > investigating': `${people} monitor`,
  'resolved > identified': `${people} monitor`,
  'resolved > monitoring': `${people} monitor`,
  'resolved > resolved': `${people} emergency`,
};

/** The states a new incident goes through to be in each state, made by the monitor where the monitor may. */
const waysTo: Readonly<Record<string, readonly [State, ...State[]]>> = {
  draft: ['draft'],
  withdrawn: ['draft', 'withdrawn'],
  dismissed: ['draft', 'dismissed'],
  investigating: ['investigating'],
  identified: ['identified'],
  monitoring: ['monitoring'],
  resolved: ['investigating', 'resolved'],
};

/** The same for incidents that a person published from a draft, which are no longer the monitor's. */
const waysFromDraft: Readonly<Record<string, readonly [State, ...State[]]>> = {
  investigating: ['draft', 'investigating'],
  identified: ['draft', 'identified'],
  monitoring: ['draft', 'monitoring'],
  resolved: ['draft', 'investigating', 'resolved'],
};

/** Brings a new incident into a state and gives its id. */
async function bringTo(
  { incidents }: IStatusContentServices,
  state: string,
  key: string,
  ways = waysTo,
): Promise<string> {
  const [first, ...others] = ways[state] ?? ['draft'];
  const { target } = await incidents.open(
    requestAs('monitor', `${key} open`),
    describeOpening(first),
  );
  for (const next of others) {
    const isByPerson = next === 'dismissed' || ways === waysFromDraft;
    const maker = isByPerson ? 'member' : 'monitor';
    const update = { state: next as IncidentState, message: 'More.' };
    await incidents.update(requestAs(maker, `${key} ${next}`), target.id, update);
  }
  return target.id;
}

/** Tries one move of a new incident, and says whether it was made. */
async function tryMove(
  content: IStatusContentServices,
  [from, to]: readonly [string, State],
  maker: ChangeActorKind,
  ways = waysTo,
): Promise<boolean> {
  const key = `${from} ${to} ${maker} ${ways === waysTo ? '' : 'draft'}`;
  const request = requestAs(maker, key);
  const id = from === 'new' ? '' : await bringTo(content, from, key, ways);
  const opening = describeOpening(to, { startedAt: 0, displayAt: startMs });
  const update = { state: to as IncidentState, message: 'Now.' };
  const [result] = await Promise.allSettled([
    from === 'new'
      ? content.incidents.open(request, opening)
      : content.incidents.update(request, id, update),
  ]);
  if (result.status === 'fulfilled') return true;
  expect(result.reason).toMatchObject({
    code: 'Status/ChangeRefused',
    refusal: 'moveNotAllowed',
    message: expect.stringContaining(`"${to.replace('_', ' ')}"`) as string,
  });
  return false;
}

/** The tests of the whole table. */
function defineTableTests(databases: IStatusStoreDatabases): void {
  it('refuses every move that is not in the table', async () => {
    const { firstContent } = await openComponentServers(databases);

    for (const from of ['new', ...Object.keys(waysTo)]) {
      for (const to of everyState) {
        const makers = (allowedMoves[`${from} > ${to}`] ?? '').split(' ');
        for (const maker of Object.values(ChangeActorKind)) {
          const isMade = await tryMove(firstContent, [from, to], maker);
          expect(isMade, `${from} > ${to} by ${maker}`).toBe(makers.includes(maker));
        }
      }
    }
  });

  it('writes nothing for a refused move, and says in plain words what is wrong', async () => {
    const { first, firstContent } = await openComponentServers(databases);
    const id = await bringTo(firstContent, 'dismissed', 'i');
    const before = await readEverything(first);
    const update = { state: 'investigating' as IncidentState, message: 'It is down.' };

    await expect(firstContent.incidents.update(describeRequest('u'), id, update)).rejects.toThrow(
      'Nothing was saved, because something that is "dismissed" cannot become "investigating" this way. Look at it as it is now, and choose another state.',
    );

    expect(await readEverything(first)).toEqual(before);
  });
}

/** The tests of incidents that were drafts. */
function defineFormerDraftTests(databases: IStatusStoreDatabases): void {
  it('refuses the same moves of an incident that was a draft', async () => {
    const { firstContent } = await openComponentServers(databases);

    for (const from of Object.keys(waysFromDraft)) {
      for (const to of everyState) {
        const makers = (allowedMoves[`${from} > ${to}`] ?? '').split(' ');
        for (const maker of Object.values(ChangeActorKind)) {
          const isAllowed = makers.includes(maker) && maker !== ChangeActorKind.monitor;
          const isMade = await tryMove(firstContent, [from, to], maker, waysFromDraft);
          expect(isMade, `${from} > ${to} by ${maker}`).toBe(isAllowed);
        }
      }
    }
  });

  it('refuses a withdrawal when the draft is published just before it is written', async () => {
    const { database, firstClock, firstContent, secondContent } =
      await openComponentServers(databases);
    const id = await bringTo(firstContent, 'draft', 'd');
    const publishing = { state: 'investigating' as IncidentState };
    const requests = [describeRequest('p')];
    const store = createStatusStore(
      interruptBeforeBatch(database, async () => {
        for (const request of requests.splice(0)) {
          await secondContent.incidents.update(request, id, publishing);
        }
      }),
      { clock: firstClock, random: new CountingRandom(3) },
    );
    const slow = createStatusContentServices(store, {
      ...{ clock: firstClock, random: new CountingRandom(4) },
    });

    const withdrawal = { state: 'withdrawn' as IncidentState };
    await expect(
      slow.incidents.update(requestAs('monitor', 'w'), id, withdrawal),
    ).rejects.toMatchObject({ refusal: 'moveNotAllowed' });

    const incident = await requireRead(firstContent, id);
    expect(incident.state).toBe('investigating');
    expect(incident.updates).toHaveLength(2);
  });
}

/** The tests of what the monitor may do to its own incidents. */
function defineMonitorTests(databases: IStatusStoreDatabases): void {
  it('keeps the monitor off an incident a person has touched', async () => {
    const { firstContent } = await openComponentServers(databases);
    const { incidents } = firstContent;
    const resolving = { state: 'resolved' as IncidentState, message: 'All checks pass.' };
    const touches: ReadonlyArray<(id: string, updateId: string) => Promise<unknown>> = [
      (id): Promise<unknown> =>
        incidents.update(describeRequest('t0'), id, { message: 'We are on it.' }),
      (id): Promise<unknown> => incidents.change(describeRequest('t1'), id, { name: 'Cards fail' }),
      (id, updateId): Promise<unknown> =>
        incidents.editUpdate(describeRequest('t2'), id, updateId, { message: 'Cards fail.' }),
    ];

    for (const [number, touch] of touches.entries()) {
      const id = await bringTo(firstContent, 'investigating', String(number));
      const { isAutomatic, updates } = await requireRead(firstContent, id);
      expect(isAutomatic).toBe(true);
      await touch(id, updates[0]?.id ?? '');
      expect((await requireRead(firstContent, id)).isAutomatic).toBe(false);
      await expect(
        incidents.update(requestAs('monitor', `m${String(number)}`), id, resolving),
      ).rejects.toMatchObject({ refusal: 'moveNotAllowed' });
    }
  });

  it('lets the monitor come back to its own within 30 minutes only', async () => {
    const { firstClock, firstContent } = await openComponentServers(databases);
    const { incidents } = firstContent;
    const moves = [
      ['withdrawn', 'draft'],
      ['resolved', 'investigating'],
    ] as const;

    for (const [from, to] of moves) {
      const soon = await bringTo(firstContent, from, `${from} soon`);
      const late = await bringTo(firstContent, from, `${from} late`);
      const again = { state: to as IncidentState, message: 'It fails again.' };
      firstClock.nowMs += 30 * 60_000;
      await incidents.update(requestAs('monitor', `${from} 1`), soon, again);
      firstClock.nowMs += 1;
      await expect(
        incidents.update(requestAs('monitor', `${from} 2`), late, again),
      ).rejects.toMatchObject({ refusal: 'moveNotAllowed' });
      expect(await requireRead(firstContent, soon)).toMatchObject({ state: to, resolvedAt: null });
    }
  });
}

/** The test of an incident that comes back. */
function defineReopenTests(databases: IStatusStoreDatabases): void {
  it('reopens a resolved incident', async () => {
    const { firstClock, firstContent } = await openComponentServers(databases);
    const { incidents } = firstContent;
    const [api = ''] = await createComponents(firstContent, 'API');
    const opening = describeOpening('investigating', { components: [say(api, 'major_outage')] });
    const { target } = await incidents.open(describeRequest('i'), opening);
    firstClock.nowMs = startMs + 1000;
    const resolving = { state: 'resolved' as IncidentState, message: 'It works.' };
    await incidents.update(describeRequest('u1'), target.id, resolving);
    expect(await requireRead(firstContent, target.id)).toMatchObject({
      state: 'resolved',
      resolvedAt: startMs + 1000,
      impact: 'critical',
    });

    const reopening = { state: 'identified' as IncidentState, message: 'It is back.' };
    await incidents.update(describeRequest('u2'), target.id, reopening);

    expect((await readComponent(firstContent, api)).shownStatus).toBe('major_outage');
    const incident = await requireRead(firstContent, target.id);
    expect(incident).toMatchObject({ state: 'identified', resolvedAt: null });
    expect(incident.updates.map(({ components }) => components)).toEqual([
      [{ id: api, oldStatus: 'operational', newStatus: 'major_outage', isSaid: true }],
      [{ id: api, oldStatus: 'major_outage', newStatus: 'operational', isSaid: false }],
      [{ id: api, oldStatus: 'operational', newStatus: 'major_outage', isSaid: false }],
    ]);
  });
}

/** The test of a draft from its first failure to its publishing. */
function defineDraftTests(databases: IStatusStoreDatabases): void {
  it('keeps a draft from readers, and publishes it with what it says', async () => {
    const { first, firstClock, firstContent } = await openComponentServers(databases);
    const { incidents } = firstContent;
    const [api = '', web = ''] = await createComponents(firstContent, 'API', 'Web');
    const opening = describeOpening('draft', {
      message: 'The API fails.',
      components: [say(api, 'partial_outage')],
    });
    const { target } = await incidents.open(requestAs('monitor', 'd'), opening);
    firstClock.nowMs = startMs + 1000;
    await incidents.update(requestAs('monitor', 'join'), target.id, {
      components: [say(web, 'partial_outage')],
    });
    expect(await requireRead(firstContent, target.id)).toMatchObject({
      ...{ state: 'draft', publishedAt: null, isAutomatic: true, impact: 'major' },
      components: [say(api, 'partial_outage'), say(web, 'partial_outage')],
    });
    expect(await countRows(first, 'incidentUpdate', 'isPublic = 1')).toBe(0);

    await incidents.update(describeRequest('p'), target.id, {
      state: 'investigating' as IncidentState,
      components: [say(web, 'operational')],
    });

    const incident = await requireRead(firstContent, target.id);
    expect(incident).toMatchObject({
      ...{ state: 'investigating', publishedAt: startMs + 1000, isAutomatic: false },
      ...{ origin: 'monitor', isBackfilled: false },
    });
    expect(incident.updates.filter(({ isPublic }) => isPublic)).toMatchObject([
      { body: 'The API fails.', components: [{ id: api }, { id: web, newStatus: 'operational' }] },
    ]);
    expect((await readComponent(firstContent, api)).shownStatus).toBe('partial_outage');
    expect((await readComponent(firstContent, web)).shownStatus).toBe('operational');
  });
}

/**
 * The tests of the moves of an incident (F50, SP-30; appendix 2 §I).
 *
 * @param databases - opens the adapter's databases.
 */
export function defineIncidentMoveTests(databases: IStatusStoreDatabases): void {
  defineTableTests(databases);
  defineFormerDraftTests(databases);
  defineMonitorTests(databases);
  defineReopenTests(databases);
  defineDraftTests(databases);
}
