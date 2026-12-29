import { expect, it } from 'vitest';

import { ChangeTargetKind } from '../enums/change-target-kind.enum.js';
import { IncidentState } from '../enums/incident-state.enum.js';
import type { IIncidentListEntry } from '../interfaces/i-incident-list-entry.js';
import type { IStatusContentServices } from '../interfaces/i-status-content-services.js';
import {
  createComponents,
  describeRequest,
  openComponentServers,
} from './status-components-fixture.spec-support.js';
import { planDowntime } from './status-downtimes-fixture.spec-support.js';
import { describeOpening, requestAs, say } from './status-incidents-fixture.spec-support.js';
import { type IStatusStoreDatabases, startMs } from './status-store-fixture.spec-support.js';

/** A page with an incident and a downtime. */
interface IBothKinds {
  content: IStatusContentServices;
  id: string;
  plannedId: string;
}

/** The names of a list, in its order. */
function listNames(entries: readonly IIncidentListEntry[]): string[] {
  return entries.map(({ name }) => name);
}

/** Opens an incident with a second update, a draft, and a downtime that is cancelled. */
async function openBothKinds(databases: IStatusStoreDatabases): Promise<IBothKinds> {
  const { firstContent: content } = await openComponentServers(databases);
  const { downtimes, incidents } = content;
  const [api = ''] = await createComponents(content, 'API');
  const opening = describeOpening('identified', { components: [say(api, 'major_outage')] });
  const { id } = (await incidents.open(describeRequest('i'), opening)).target;
  await incidents.update(describeRequest('u'), id, { message: 'The CACHE is full.' });
  await incidents.open(requestAs('monitor', 'd'), describeOpening('draft'));
  const plannedId = await planDowntime(content, { componentIds: [api] });
  await downtimes.update(describeRequest('c'), plannedId, { state: IncidentState.cancelled });
  return { content, id, plannedId };
}

/** The tests of incidents and downtime in one list. */
function defineTogetherTests(databases: IStatusStoreDatabases): void {
  const states = [IncidentState.identified, IncidentState.cancelled];

  it('reads incidents and downtime together, whole ones, the newest start first', async () => {
    const { content, id, plannedId } = await openBothKinds(databases);
    const { downtimes, events, incidents } = content;
    const incident = await incidents.read('page', id);
    const downtime = await downtimes.read('page', plannedId);

    expect(await events.list('page', { states, offset: 0, limit: 9 })).toEqual([
      ...[downtime, incident],
    ]);
    expect(await events.list('page', { states, offset: 1, limit: 9 })).toEqual([incident]);
    expect(await events.read('page', id)).toEqual(incident);
    expect(await events.read('page', plannedId)).toEqual(downtime);
    expect(await events.read('elsewhere', id)).toBeNull();
  });

  it('finds them by a text in any case, and takes no pattern', async () => {
    const { content, id, plannedId } = await openBothKinds(databases);
    const find = async (text: string): Promise<string[]> => {
      const found = await content.events.list('page', { states, text, offset: 0, limit: 9 });
      return found.map((event) => event.id);
    };

    expect([await find('cache'), await find('completed')]).toEqual([[id], [plannedId]]);
    expect([await find('100%'), await find('_')]).toEqual([[], []]);
  });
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
    const asked = ['i', 'u', 'j', 'never'].map((id) => changeLog.hasChange({ ...incident, id }));
    expect(await Promise.all(asked)).toEqual([true, true, false, false]);
  });
  defineTogetherTests(databases);
}
