import { expect, it } from 'vitest';

import { ComponentStatus } from '../enums/component-status.enum.js';
import type { IncidentState } from '../enums/incident-state.enum.js';
import type { IStatusContentServices } from '../interfaces/i-status-content-services.js';
import { UptimeService } from '../services/uptime.service.js';
import { UptimeDayService } from '../services/uptime-day.service.js';
import {
  createComponents,
  describeRequest,
  openComponentServers,
  readComponent,
  readSpans,
} from './status-components-fixture.spec-support.js';
import {
  describeDowntime,
  goTo,
  hour,
  planDowntime,
  requireDowntimeRead,
} from './status-downtimes-fixture.spec-support.js';
import { describeOpening, requestAs, say } from './status-incidents-fixture.spec-support.js';
import type { IStatusStoreDatabases } from './status-store-fixture.spec-support.js';

/** Reads what each of some components shows. */
async function readShown(content: IStatusContentServices, ids: string[]): Promise<string[]> {
  const components = await Promise.all(ids.map((id) => readComponent(content, id)));
  return components.map(({ shownStatus }) => shownStatus);
}

/** The test of claims that meet. */
function defineReleaseTests(databases: IStatusStoreDatabases): void {
  it('gives up only its own claim at the end', async () => {
    const { firstClock, firstContent } = await openComponentServers(databases);
    const { downtimes, incidents, components } = firstContent;
    const componentIds = await createComponents(firstContent, 'API', 'Web', 'Mail');
    const [api = '', , mail = ''] = componentIds;
    const id = await planDowntime(firstContent, { componentIds });
    await downtimes.update(describeRequest('s'), id, goTo('in_progress'));
    const atStart = await readShown(firstContent, componentIds);

    const outage = describeOpening('investigating', { components: [say(api, 'major_outage')] });
    await incidents.open(describeRequest('i'), outage);
    const ownStatus = ComponentStatus.degradedPerformance;
    await components.change(describeRequest('h'), mail, { ownStatus });
    const during = await readShown(firstContent, componentIds);
    firstClock.nowMs = hour(3);
    await downtimes.update(requestAs('clock', 'e'), id, goTo('completed'));

    expect([atStart, during, await readShown(firstContent, componentIds)]).toEqual([
      ['under_maintenance', 'under_maintenance', 'under_maintenance'],
      ['major_outage', 'under_maintenance', 'degraded_performance'],
      ['major_outage', 'operational', 'degraded_performance'],
    ]);
  });
}

/** The tests of components that a person sets back. */
function defineKeepTests(databases: IStatusStoreDatabases): void {
  it('leaves its components under maintenance by hand when they are not to be released', async () => {
    const { firstClock, firstContent } = await openComponentServers(databases);
    const { downtimes, components } = firstContent;
    const componentIds = await createComponents(firstContent, 'API', 'Mail');
    const [, mail = ''] = componentIds;
    const ownStatus = ComponentStatus.degradedPerformance;
    await components.change(describeRequest('h'), mail, { ownStatus });
    const id = await planDowntime(firstContent, { componentIds, isReleasingComponents: false });
    await downtimes.update(describeRequest('s'), id, goTo('in_progress'));
    firstClock.nowMs = hour(3);
    await downtimes.update(describeRequest('e'), id, goTo('completed'));

    // What a person had said of a component is worse, and stays.
    const kept = ['under_maintenance', 'degraded_performance'];
    expect(await readShown(firstContent, componentIds)).toEqual(kept);
    const { steps, updates } = await requireDowntimeRead(firstContent, id);
    expect([steps.release, updates.at(-1)?.components]).toEqual([
      { dueAt: hour(3), isOn: false, doneAt: null },
      [],
    ]);
  });

  it('does not put a component back under maintenance when the end is corrected', async () => {
    const { firstContent } = await openComponentServers(databases);
    const { downtimes, components } = firstContent;
    const [api = ''] = await createComponents(firstContent, 'API');
    const parts = { componentIds: [api], isReleasingComponents: false };
    const id = await planDowntime(firstContent, parts);
    await downtimes.update(describeRequest('s'), id, goTo('in_progress'));
    const updateId = 'theendtheend';
    await downtimes.update(describeRequest('e'), id, goTo('completed', { updateId }));
    expect((await readComponent(firstContent, api)).ownStatus).toBe('under_maintenance');
    const ownStatus = ComponentStatus.operational;
    await components.change(describeRequest('b'), api, { ownStatus });

    const edit = { message: 'All done.' };
    await downtimes.editUpdate(describeRequest('c'), id, updateId, edit);
    expect((await readComponent(firstContent, api)).shownStatus).toBe('operational');
  });

  it('keeps nothing under maintenance that never was, or whose downtime was cancelled', async () => {
    const { firstContent } = await openComponentServers(databases);
    const { downtimes } = firstContent;
    const componentIds = await createComponents(firstContent, 'API');
    const parts = { componentIds, isReleasingComponents: false };
    const silent = { ...parts, name: 'silent', isClaimingComponents: false };
    const unclaimed = await planDowntime(firstContent, silent);
    await downtimes.update(describeRequest('s1'), unclaimed, goTo('in_progress'));
    await downtimes.update(describeRequest('e1'), unclaimed, goTo('completed'));
    const cancelled = await planDowntime(firstContent, { ...parts, name: 'cancelled' });
    await downtimes.update(describeRequest('s2'), cancelled, goTo('in_progress'));
    await downtimes.update(describeRequest('e2'), cancelled, goTo('cancelled'));
    const over = { ...parts, name: 'over', state: 'completed' as IncidentState };
    await downtimes.open(requestAs('import', 'i'), describeDowntime(over));

    expect(await readShown(firstContent, componentIds)).toEqual(['operational']);
  });
}

/** The tests of what stays on record. */
function defineRecordTests(databases: IStatusStoreDatabases): void {
  it('records what its components showed, and when', async () => {
    const { first, firstClock, firstContent } = await openComponentServers(databases);
    const { downtimes } = firstContent;
    const [api = ''] = await createComponents(firstContent, 'API');
    const id = await planDowntime(firstContent, { componentIds: [api] });
    firstClock.nowMs = hour(2);
    await downtimes.update(describeRequest('s'), id, goTo('in_progress'));
    firstClock.nowMs = hour(8);
    await downtimes.update(describeRequest('v'), id, goTo('verifying'));
    // It ended at nine, which is only said at ten.
    firstClock.nowMs = hour(10);
    await downtimes.update(describeRequest('e'), id, goTo('completed', { displayAt: hour(9) }));

    expect(await readSpans(first, api)).toEqual([
      { status: 'operational', startedAt: hour(0), endedAt: hour(2) },
      { status: 'under_maintenance', startedAt: hour(2), endedAt: hour(9) },
      { status: 'operational', startedAt: hour(9), endedAt: null },
    ]);
    const downtime = await requireDowntimeRead(firstContent, id);
    expect(downtime).toMatchObject({ monitoringAt: hour(8), resolvedAt: hour(9) });
    expect(downtime.updates.map(({ components }) => components)).toMatchObject([
      [],
      [{ id: api, oldStatus: 'operational', newStatus: 'under_maintenance' }],
      [],
      [{ id: api, oldStatus: 'under_maintenance', newStatus: 'operational' }],
    ]);
  });

  it('takes nothing off the uptime', async () => {
    const { first, firstContent } = await openComponentServers(databases);
    const [api = ''] = await createComponents(firstContent, 'API');
    const id = await planDowntime(firstContent, { componentIds: [api] });
    await firstContent.downtimes.update(describeRequest('s'), id, goTo('in_progress'));
    const spans = await readSpans(first, api);
    expect(spans.at(-1)).toMatchObject({ status: 'under_maintenance' });

    const day = {
      date: '2026-12-29',
      startsAt: hour(0),
      endsAt: hour(24),
      lengthMs: hour(24) - hour(0),
    };
    const history = { startDate: null, spans, storedDays: [] };
    const days = new UptimeDayService().workOutDays(history, [day]);
    expect(new UptimeService().workOutPercent(days)).toBe(100);
  });
}

/** The test of downtime that claims nothing. */
function defineNoClaimTests(databases: IStatusStoreDatabases): void {
  it('claims nothing before the start, after a cancellation, or with that switch off', async () => {
    const { first, firstClock, firstContent } = await openComponentServers(databases);
    const { downtimes } = firstContent;
    const [api = ''] = await createComponents(firstContent, 'API');
    const id = await planDowntime(firstContent, { componentIds: [api] });
    firstClock.nowMs = hour(1);
    await downtimes.update(describeRequest('c'), id, goTo('cancelled'));
    expect(await requireDowntimeRead(firstContent, id)).toMatchObject({
      ...{ state: 'cancelled', resolvedAt: hour(1), startedAt: hour(2) },
      steps: { start: { doneAt: null }, end: { doneAt: null } },
    });
    const silent = describeDowntime({
      ...{ componentIds: [api], isClaimingComponents: false },
      state: 'in_progress' as IncidentState,
    });
    const { target } = await downtimes.open(describeRequest('b'), silent);

    expect(await readSpans(first, api)).toHaveLength(1);
    expect(await requireDowntimeRead(firstContent, target.id)).toMatchObject({
      ...{ state: 'in_progress', impact: 'maintenance', components: [say(api, 'operational')] },
      steps: { start: { doneAt: hour(1) }, claim: { isOn: false, doneAt: null } },
    });
  });
}

/** The test of downtime that was not planned here from the first. */
function definePastTests(databases: IStatusStoreDatabases): void {
  it('counts downtime that is running already from its planned start', async () => {
    const { first, firstClock, firstContent } = await openComponentServers(databases);
    const { downtimes } = firstContent;
    const [api = '', web = ''] = await createComponents(firstContent, 'API', 'Web');
    firstClock.nowMs = hour(5);
    const running = describeDowntime({
      ...{ componentIds: [api], scheduledUntil: hour(6) },
      state: 'in_progress' as IncidentState,
    });
    const { id } = (await downtimes.open(describeRequest('r'), running)).target;
    const over = describeDowntime({
      ...{ componentIds: [web], displayAt: hour(3) },
      state: 'completed' as IncidentState,
    });
    const imported = (await downtimes.open(requestAs('import', 'i'), over)).target;

    expect(await requireDowntimeRead(firstContent, id)).toMatchObject({ startedAt: hour(2) });
    expect((await readSpans(first, api)).at(-1)).toEqual({
      ...{ status: 'under_maintenance', startedAt: hour(2), endedAt: null },
    });
    expect(await requireDowntimeRead(firstContent, imported.id)).toMatchObject({
      ...{ origin: 'import', isBackfilled: true, startedAt: hour(2), resolvedAt: hour(3) },
    });
    expect(await readSpans(first, web)).toContainEqual({
      ...{ status: 'under_maintenance', startedAt: hour(2), endedAt: hour(3) },
    });
  });
}

/**
 * The tests of what a downtime makes its components show (F50, SP-59, SP-60; design part 1 §4.3).
 *
 * @param databases - opens the adapter's databases.
 */
export function defineDowntimeClaimTests(databases: IStatusStoreDatabases): void {
  defineReleaseTests(databases);
  defineKeepTests(databases);
  defineRecordTests(databases);
  defineNoClaimTests(databases);
  definePastTests(databases);
}
