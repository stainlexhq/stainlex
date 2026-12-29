import { expect, it } from 'vitest';

import { ChangeTargetKind } from '../enums/change-target-kind.enum.js';
import { IncidentState } from '../enums/incident-state.enum.js';
import type { IIncidentListEntry } from '../interfaces/i-incident-list-entry.js';
import {
  createComponents,
  describeRequest,
  openComponentServers,
} from './status-components-fixture.spec-support.js';
import { describeOpening, requestAs, say } from './status-incidents-fixture.spec-support.js';
import { type IStatusStoreDatabases, startMs } from './status-store-fixture.spec-support.js';

/** The names of a list, in its order. */
function listNames(entries: readonly IIncidentListEntry[]): string[] {
  return entries.map(({ name }) => name);
}

/**
 * The tests of what the team's lists of incidents hold (F50, design appendix §D, screen 3).
 *
 * @param databases - opens the adapter's databases.
 */
export function defineIncidentListTests(databases: IStatusStoreDatabases): void {
  it('lists incidents by their state, the latest first, a part at a time', async () => {
    const { firstContent } = await openComponentServers(databases);
    const { incidents } = firstContent;
    for (const [number, minutesAgo] of [5, 90, 90, 30].entries()) {
      const startedAt = startMs - minutesAgo * 60_000;
      const opening = { name: `Past ${String(number)}`, startedAt, displayAt: startMs };
      await incidents.open(
        describeRequest(`p${String(number)}`),
        describeOpening('resolved', opening),
      );
    }
    await incidents.open(requestAs('monitor', 'd'), describeOpening('draft'));
    const states = [IncidentState.resolved];

    const firstPart = await incidents.list('page', { states, limit: 3 });
    const lastOfPart = firstPart.at(-1);
    if (lastOfPart === undefined) throw new Error('the list is empty');
    const secondPart = await incidents.list('page', { states, limit: 3, after: lastOfPart });

    expect(listNames(firstPart).slice(0, 2)).toEqual(['Past 0', 'Past 3']);
    expect([...listNames(firstPart), ...listNames(secondPart)].toSorted()).toEqual([
      ...['Past 0', 'Past 1', 'Past 2', 'Past 3'],
    ]);
    expect(await incidents.list('elsewhere', { states, limit: 3 })).toEqual([]);
  });

  it('lists the components and the last public update of each', async () => {
    const { firstContent } = await openComponentServers(databases);
    const { incidents } = firstContent;
    const [api = '', web = ''] = await createComponents(firstContent, 'API', 'Web');
    const components = [say(web, 'major_outage'), say(api, 'partial_outage')];
    const opening = describeOpening('investigating', { components });
    const { id } = (await incidents.open(describeRequest('i'), opening)).target;
    const draft = await incidents.open(requestAs('monitor', 'd'), describeOpening('draft'));
    const states = [IncidentState.investigating, IncidentState.draft];

    const entries = await incidents.list('page', { states, limit: 9 });

    expect(entries.find((entry) => entry.id === id)).toEqual({
      ...{ id, name: 'Payments fail', state: 'investigating', impact: 'major' },
      ...{ impactOverride: null, startedAt: startMs, resolvedAt: null, components },
      lastUpdateAt: startMs,
    });
    expect(entries.find((entry) => entry.id === draft.target.id)?.lastUpdateAt).toBeNull();
  });

  it('tells everything that was done to one incident, the oldest first', async () => {
    const { firstContent } = await openComponentServers(databases);
    const { incidents, changeLog } = firstContent;
    const { target } = await incidents.open(describeRequest('i'), describeOpening('investigating'));
    await incidents.open(describeRequest('j'), describeOpening('investigating'));
    await incidents.update(describeRequest('u'), target.id, { message: 'More.' });
    const incident = { pageId: 'page', target: { kind: ChangeTargetKind.incident, id: target.id } };

    const changes = await changeLog.readChangesSince(incident, 0);

    expect(changes.map(({ id, action }) => [id, action])).toEqual([
      ['i', 'create'],
      ['u', 'addUpdate'],
    ]);
  });
}
