import { expect, it } from 'vitest';

import { IncidentState } from '../enums/incident-state.enum.js';
import type { IIncidentListEntry } from '../interfaces/i-incident-list-entry.js';
import type { IStatusStore } from '../interfaces/i-status-store.js';
import {
  buildClockwork,
  type IClockServers,
  openClockServers,
} from './status-clock-fixture.spec-support.js';
import { describeRequest } from './status-components-fixture.spec-support.js';
import { describeSignal, follow, keepSignal } from './status-drafts-steps.spec-support.js';
import {
  interruptBeforeBatch,
  type IStatusStoreDatabases,
} from './status-store-fixture.spec-support.js';

const { draft, investigating } = IncidentState;

/** Opens two servers whose component is on automatic. */
async function openAutomatic(databases: IStatusStoreDatabases): Promise<IClockServers> {
  const servers = await openClockServers(databases);
  await switchTo(servers, true);
  return servers;
}

async function switchTo(
  { componentId, secondContent }: IClockServers,
  isAutomatic: boolean,
): Promise<void> {
  const request = describeRequest(`switch ${String(isAutomatic)}`);
  await secondContent.components.change(request, componentId, { isAutomatic });
}

/** @returns every incident but the two that every test database begins with. */
async function listAll({ firstContent }: IClockServers): Promise<IIncidentListEntry[]> {
  const query = { states: Object.values(IncidentState), limit: 50 };
  const entries = await firstContent.incidents.list('page', query);
  return entries.filter(({ id }) => !['outage', 'slowness'].includes(id));
}

/** @returns how many incidents were counted for the component's day. */
async function readCount({ reader }: IStatusStore): Promise<number | undefined> {
  const [row] = await reader.readAll<{ automaticCount: number }>({
    sql: 'SELECT automaticCount FROM signal',
    values: [],
  });
  return row?.automaticCount;
}

/**
 * The tests of what is published without a person, against other servers and people at the same moment (F50, design part 2
 * §6.6).
 *
 * @param databases - opens the adapter's databases.
 */
export function defineAutomaticTests(databases: IStatusStoreDatabases): void {
  it('publishes one incident with two servers, and counts it once', async () => {
    const servers = await openAutomatic(databases);
    const signals = [describeSignal(servers.componentId)];
    await servers.first.outsideWrites.write(signals.map(keepSignal));

    const both = [servers.firstClockwork, servers.secondClockwork];
    await Promise.all(both.map(({ drafts }) => drafts.followSignals('page', signals)));

    expect(await listAll(servers)).toMatchObject([{ state: investigating }]);
    expect(await readCount(servers.first)).toBe(1);
  });

  it('publishes nothing when a person switches it off between the decision and the write', async () => {
    const servers = await openAutomatic(databases);
    const { componentId, database, first, firstClock, gate } = servers;
    const signals = [describeSignal(componentId)];
    await first.outsideWrites.write(signals.map(keepSignal));
    let batchCount = 0;
    const interrupted = interruptBeforeBatch(database, async () => {
      batchCount += 1;
      if (batchCount === 1) await switchTo(servers, false);
    });

    await buildClockwork(interrupted, firstClock, gate).drafts.followSignals('page', signals);
    expect(await listAll(servers)).toEqual([]);

    await follow(servers, signals);
    expect(await listAll(servers)).toMatchObject([{ state: draft }]);
  });

  it('publishes one draft with two servers once the changes are taken in', async () => {
    const servers = await openAutomatic(databases);
    const signals = [describeSignal(servers.componentId)];
    servers.gate.isOpen = false;
    await follow(servers, signals);
    expect(await listAll(servers)).toMatchObject([{ state: draft }]);

    servers.gate.isOpen = true;
    const both = [servers.firstClockwork, servers.secondClockwork];
    await Promise.all(both.map(({ drafts }) => drafts.followSignals('page', signals)));

    const [entry] = await listAll(servers);
    const incident = await servers.firstContent.incidents.read('page', entry?.id ?? '');
    expect(incident).toMatchObject({ state: investigating, isAutomatic: true });
    expect(incident?.updates).toHaveLength(2);
    expect(await readCount(servers.first)).toBe(1);
  });

  it('leaves a draft to the person who changed it before the changes were taken in', async () => {
    const servers = await openAutomatic(databases);
    const signals = [describeSignal(servers.componentId)];
    servers.gate.isOpen = false;
    await follow(servers, signals);
    const [entry] = await listAll(servers);
    const { incidents } = servers.secondContent;
    await incidents.change(describeRequest('mine'), entry?.id ?? '', { name: 'Mine' });

    servers.gate.isOpen = true;
    await follow(servers, signals, 5);

    expect(await listAll(servers)).toMatchObject([{ name: 'Mine', state: draft }]);
  });
}
