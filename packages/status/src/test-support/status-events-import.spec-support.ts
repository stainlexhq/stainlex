import { expect, it } from 'vitest';

import { ComponentStatus } from '../enums/component-status.enum.js';
import { IncidentImpact } from '../enums/incident-impact.enum.js';
import { IncidentState } from '../enums/incident-state.enum.js';
import type { IImportedIncident, ImportedUpdate } from '../interfaces/i-imported-event.js';
import {
  createComponents,
  describeRequest,
  openComponentServers,
  readSpans,
} from './status-components-fixture.spec-support.js';
import { countRows, hour, requireRead, span } from './status-incidents-fixture.spec-support.js';
import type { IStatusStoreDatabases } from './status-store-fixture.spec-support.js';

const { majorOutage, operational } = ComponentStatus;

/** @returns an update as an import brings it; its component gets a status when it names one. */
function describeUpdate(
  id: string,
  state: IncidentState,
  at: number,
  components: ImportedUpdate['components'] = [],
): ImportedUpdate {
  const time = hour(at);
  return { id, state, body: `At ${String(at)}.`, displayAt: time, createdAt: time, components };
}

/** @returns an incident of which one component is down from an hour on. */
function describeOutage(id: string, componentId: string, from: number): IImportedIncident {
  const down = { id: componentId, oldStatus: operational, newStatus: majorOutage, isSaid: true };
  return {
    ...{ id, name: `Outage ${id}`, impact: IncidentImpact.critical, impactOverride: null },
    ...{ createdAt: hour(from), updatedAt: hour(from), startedAt: hour(from) },
    ...{ metadataJson: null, postmortem: null },
    updates: [describeUpdate(`${id}-1`, IncidentState.investigating, from, [down])],
  };
}

/** @returns an incident of which one component was down from the second hour to the third. */
function describePastOutage(componentId: string): IImportedIncident {
  const past = describeOutage('past', componentId, 2);
  return {
    ...past,
    updates: [...past.updates, describeUpdate('past-2', IncidentState.resolved, 3)],
  };
}

/**
 * The tests of incidents that come from another status page (F50, design part 3 §13).
 *
 * @param databases - opens the adapter's databases.
 */
export function defineEventImportTests(databases: IStatusStoreDatabases): void {
  it('records what imported incidents claimed, writes them over themselves, and tells nobody (task 1805)', async () => {
    const { first, firstClock, firstContent } = await openComponentServers(databases);
    const [api = ''] = await createComponents(firstContent, 'API');
    firstClock.nowMs = hour(9);
    const incidents = [describePastOutage(api), describeOutage('open', api, 5)];

    await firstContent.eventImports.writeIncidents(describeRequest('i1'), incidents);
    await firstContent.eventImports.writeIncidents(describeRequest('i2'), incidents);
    // What it showed before now is worked out at the end.
    expect(await readSpans(first, api)).toHaveLength(2);
    expect(await firstContent.eventImports.listSpanPortions('page')).toEqual([[api]]);
    await firstContent.eventImports.rebuildSpans(describeRequest('s1'), [api]);

    const outages = [
      span('operational', 0, 2),
      span('major_outage', 2, 3),
      span('operational', 3, 5),
    ];
    expect(await readSpans(first, api)).toEqual([...outages, span('major_outage', 5, null)]);
    expect(await countRows(first, 'incidentUpdate', 'isTold = 1 AND isTellingWanted = 0')).toBe(3);
    expect(await countRows(first, 'notice', 'TRUE')).toBe(0);

    // It goes on here by the same rules as one that was written here.
    await firstContent.incidents.update(describeRequest('u1'), 'open', {
      ...{ state: IncidentState.resolved, message: 'Over.' },
    });
    expect(await readSpans(first, api)).toEqual([
      ...[...outages, span('major_outage', 5, 9)],
      span('operational', 9, null),
    ]);
  });

  it('writes imported texts that are longer together than D1 takes in one value (task 1805)', async () => {
    const { firstContent } = await openComponentServers(databases);
    const [api = ''] = await createComponents(firstContent, 'API');
    const body = 'ü'.repeat(25_000);
    const incidents = Array.from({ length: 50 }, (_value, place) => {
      const incident = describeOutage(`long${String(place)}`, api, 0);
      return { ...incident, updates: incident.updates.map((update) => ({ ...update, body })) };
    });

    await firstContent.eventImports.writeIncidents(describeRequest('i1'), incidents);

    expect((await requireRead(firstContent, 'long49')).updates[0]?.body).toBe(body);
  });
}
