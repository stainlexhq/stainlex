import { expect, it } from 'vitest';

import { ComponentStatus } from '../enums/component-status.enum.js';
import { IncidentState } from '../enums/incident-state.enum.js';
import { SignalState } from '../enums/signal-state.enum.js';
import type { IComponentSignal } from '../interfaces/i-component-signal.js';
import type { IIncident } from '../interfaces/i-incident.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import { ComponentSignalService } from '../services/component-signal.service.js';
import {
  buildClockwork,
  type IClockServers,
  openClockServers,
} from './status-clock-fixture.spec-support.js';
import { createComponents, describeRequest } from './status-components-fixture.spec-support.js';
import { goTo, hour, planDowntime } from './status-downtimes-fixture.spec-support.js';
import { describeOpening, say } from './status-incidents-fixture.spec-support.js';
import {
  interruptBeforeBatch,
  type IStatusStoreDatabases,
  startMs,
} from './status-store-fixture.spec-support.js';

const minuteMs = 60_000;
const { draft, dismissed, withdrawn } = IncidentState;

/** @returns what the checks say of a component that fails since the clocks' start, with parts of it replaced. */
export function describeSignal(
  componentId: string,
  parts: Partial<IComponentSignal> = {},
): IComponentSignal {
  return {
    ...{ componentId, state: SignalState.failing, failingSince: startMs, passingSince: null },
    ...{ status: ComponentStatus.partialOutage, verdicts: [] },
    ...parts,
  };
}

/** @returns the statement that keeps what the checks say. */
export function keepSignal(signal: IComponentSignal): IStatusStatement {
  const { componentId, state, failingSince, passingSince } = signal;
  return {
    sql: `INSERT INTO signal (componentId, state, failingSince, passingSince) VALUES (?1, ?2, ?3, ?4)
  ON CONFLICT (componentId) DO UPDATE SET state = excluded.state, failingSince = excluded.failingSince,
    passingSince = excluded.passingSince`,
    values: [componentId, state, failingSince, passingSince],
  };
}

/** Keeps what the checks say, and lets the first server follow it at a time. */
export async function follow(
  { first, firstClock, firstClockwork }: IClockServers,
  signals: readonly IComponentSignal[],
  minute = 3,
): Promise<void> {
  firstClock.nowMs = startMs + minute * minuteMs;
  await first.outsideWrites.write(signals.map(keepSignal));
  await firstClockwork.drafts.followSignals('page', signals);
}

/** Lists the drafts, the withdrawn and the dismissed ones included. */
async function listDrafts({ firstContent }: IClockServers): Promise<IIncident[]> {
  const states = [draft, dismissed, withdrawn];
  const entries = await firstContent.incidents.list('page', { states, limit: 50 });
  const incidents = await Promise.all(
    entries.map(({ id }) => firstContent.incidents.read('page', id)),
  );
  return incidents.filter((incident) => incident !== null);
}

/** The tests of two makers at the same time. */
function defineDraftRaceTests(databases: IStatusStoreDatabases): void {
  it('makes one draft with two servers', async () => {
    const servers = await openClockServers(databases);
    const signals = [describeSignal(servers.componentId)];
    await servers.first.outsideWrites.write(signals.map(keepSignal));

    const both = [servers.firstClockwork, servers.secondClockwork];
    await Promise.all(both.map(({ drafts }) => drafts.followSignals('page', signals)));

    expect(await listDrafts(servers)).toHaveLength(1);
  });

  it('makes no draft when a person reports it between the decision and the write', async () => {
    const servers = await openClockServers(databases);
    const { componentId, database, first, firstClock, gate, secondContent } = servers;
    const signals = [describeSignal(componentId)];
    await first.outsideWrites.write(signals.map(keepSignal));
    let batchCount = 0;
    const interrupted = interruptBeforeBatch(database, async () => {
      batchCount += 1;
      if (batchCount > 1) return;
      const components = [say(componentId, 'partial_outage')];
      const opening = describeOpening('investigating', { components });
      await secondContent.incidents.open(describeRequest('mine'), opening);
    });

    await buildClockwork(interrupted, firstClock, gate).drafts.followSignals('page', signals);

    expect(batchCount).toBe(1);
    expect(await listDrafts(servers)).toEqual([]);
  });

  it('makes no draft when the checks pass between the decision and the write', async () => {
    const servers = await openClockServers(databases);
    const { componentId, database, first, firstClock, gate, second } = servers;
    const signals = [describeSignal(componentId)];
    await first.outsideWrites.write(signals.map(keepSignal));
    const passing = { state: SignalState.passing, failingSince: null, passingSince: startMs };
    const interrupted = interruptBeforeBatch(database, () =>
      second.outsideWrites.write([keepSignal(describeSignal(componentId, passing))]),
    );

    await buildClockwork(interrupted, firstClock, gate).drafts.followSignals('page', signals);

    expect(await listDrafts(servers)).toEqual([]);
  });

  it('makes the other drafts when one of them fails', async () => {
    const servers = await openClockServers(databases);
    const [web = ''] = await createComponents(servers.firstContent, 'Web');
    await servers.database.writeBatch([
      {
        sql: `CREATE TRIGGER broken BEFORE INSERT ON incident WHEN NEW.name LIKE '%API%'
  BEGIN SELECT RAISE(ABORT, 'broken'); END`,
        values: [],
      },
    ]);
    const later = { failingSince: startMs + 20 * minuteMs };
    const signals = [describeSignal(servers.componentId), describeSignal(web, later)];

    await expect(follow(servers, signals, 23)).rejects.toThrow();

    expect((await listDrafts(servers)).map(({ name }) => name)).toEqual(['Problem with Web']);
  });
}

/** The tests of what a draft says. */
function defineDraftContentTests(databases: IStatusStoreDatabases): void {
  it('writes nothing while a draft says what the checks say, and tells when it gets worse', async () => {
    const servers = await openClockServers(databases);
    await follow(servers, [describeSignal(servers.componentId)]);
    await follow(servers, [describeSignal(servers.componentId)], 4);
    const [before] = await listDrafts(servers);
    expect(before?.updates).toHaveLength(1);

    const worse = { status: ComponentStatus.majorOutage };
    await follow(servers, [describeSignal(servers.componentId, worse)], 5);
    // Better for a minute is no news: a draft that changes all the time cannot be read.
    await follow(servers, [describeSignal(servers.componentId)], 6);

    const [after] = await listDrafts(servers);
    expect(after?.updates).toHaveLength(2);
    expect(after?.components).toEqual([say(servers.componentId, 'major_outage')]);
  });

  it('makes a draft for a component whose name is too long for a title', async () => {
    const servers = await openClockServers(databases);
    const [long = ''] = await createComponents(servers.firstContent, 'API '.repeat(80).trim());

    await follow(servers, [describeSignal(long)]);

    const [incident] = await listDrafts(servers);
    expect(incident?.name).toHaveLength(255);
    expect(incident?.name).toMatch(/^Problem with API .*…$/);
  });

  it('leaves a draft alone that a person has changed', async () => {
    const servers = await openClockServers(databases);
    await follow(servers, [describeSignal(servers.componentId)]);
    const [incident] = await listDrafts(servers);
    const { incidents } = servers.secondContent;
    await incidents.change(describeRequest('mine'), incident?.id ?? '', { name: 'Mine' });

    const passing = { state: SignalState.passing, passingSince: startMs + 5 * minuteMs };
    await follow(servers, [describeSignal(servers.componentId, passing)], 12);

    expect(await listDrafts(servers)).toMatchObject([{ name: 'Mine', state: draft }]);
  });
}

/** The tests of what covers a failure. */
function defineDraftCoverTests(databases: IStatusStoreDatabases): void {
  it('goes by the downtime that was, not by the one that was called off before it began', async () => {
    const servers = await openClockServers(databases);
    const { componentId, firstContent } = servers;
    const parts = { name: 'cancelled', componentIds: [componentId] };
    const id = await planDowntime(firstContent, { ...parts, scheduledUntil: hour(3) });
    await firstContent.downtimes.update(describeRequest('cancel'), id, goTo('cancelled'));

    await follow(servers, [describeSignal(componentId)]);

    expect(await listDrafts(servers)).toMatchObject([{ startedAt: startMs }]);
  });

  it('makes no draft during downtime that somebody started after its planned end', async () => {
    const servers = await openClockServers(databases);
    const { componentId, firstClock, firstContent } = servers;
    const parts = { ...{ componentIds: [componentId] }, isStartAutomatic: false };
    const id = await planDowntime(firstContent, { ...parts, scheduledFor: hour(1) });
    firstClock.nowMs = hour(4);
    await firstContent.downtimes.update(describeRequest('start'), id, goTo('in_progress'));

    await follow(servers, [describeSignal(componentId)], 5 * 60);
    expect(await listDrafts(servers)).toEqual([]);

    await firstContent.downtimes.update(describeRequest('end'), id, goTo('completed'));
    await follow(servers, [describeSignal(componentId)], 5 * 60 + 5);
    expect(await listDrafts(servers)).toMatchObject([{ startedAt: hour(5) }]);
  });

  it('begins a draft where the incident before it ended', async () => {
    const servers = await openClockServers(databases);
    const { componentId, firstClock, firstContent } = servers;
    await follow(servers, [describeSignal(componentId)]);
    const [incident] = await listDrafts(servers);
    const { incidents } = firstContent;
    const { id = '' } = incident ?? {};
    await incidents.update(describeRequest('p'), id, goTo('investigating'));
    // The service seems mended: somebody resolves it, and three minutes later it fails again.
    const passing = { state: SignalState.clearing, passingSince: startMs + 9 * minuteMs };
    await follow(servers, [describeSignal(componentId, passing)], 10);
    firstClock.nowMs = startMs + 11 * minuteMs;
    await incidents.update(describeRequest('r'), id, goTo('resolved'));

    await follow(servers, [describeSignal(componentId)], 14);

    expect(await listDrafts(servers)).toMatchObject([
      { state: draft, startedAt: startMs + 11 * minuteMs },
    ]);
  });

  it('forgets a dismissal when no check watches the component any more', async () => {
    const servers = await openClockServers(databases);
    const { componentId, first, firstClock, firstContent } = servers;
    await follow(servers, [describeSignal(componentId)]);
    const [incident] = await listDrafts(servers);
    await firstContent.incidents.update(describeRequest('d'), incident?.id ?? '', {
      state: dismissed,
    });
    await new ComponentSignalService(first, firstClock).updateSignals('page', []);

    await follow(servers, [describeSignal(componentId, { failingSince: hour(10) })], 10 * 60 + 3);

    expect((await listDrafts(servers)).map(({ state }) => state).sort()).toEqual([
      dismissed,
      draft,
    ]);
  });
}

/**
 * The tests of single steps of the monitor's drafts (F50, design part 2 §6.4).
 *
 * @param databases - opens the adapter's databases.
 */
export function defineDraftStepTests(databases: IStatusStoreDatabases): void {
  defineDraftRaceTests(databases);
  defineDraftContentTests(databases);
  defineDraftCoverTests(databases);
}
