import { expect, it } from 'vitest';

import { ComponentStatus } from '../enums/component-status.enum.js';
import {
  claim,
  createComponents,
  describeRequest,
  moveTo,
  openComponentServers,
  openEvent,
  readComponent,
  readSpans,
  writeIncident,
} from './status-components-fixture.spec-support.js';
import { type IStatusStoreDatabases, startMs } from './status-store-fixture.spec-support.js';

/** The tests of several claims on one component. */
function defineSeveralClaimsTests(databases: IStatusStoreDatabases): void {
  it('stays down while a second incident still claims it', async () => {
    const { first, second, firstClock, secondClock, firstContent } =
      await openComponentServers(databases);
    const [api = ''] = await createComponents(firstContent, 'API');
    firstClock.nowMs = startMs + 1000;
    await writeIncident(first, 'i1', [claim('outage', api, ComponentStatus.majorOutage)]);
    secondClock.nowMs = startMs + 2000;
    await writeIncident(second, 'i2', [claim('slowness', api, ComponentStatus.partialOutage)]);

    firstClock.nowMs = startMs + 3000;
    await writeIncident(first, 'i3', [moveTo('outage', 'resolved')]);
    expect((await readComponent(firstContent, api)).shownStatus).toBe('partial_outage');

    secondClock.nowMs = startMs + 4000;
    await writeIncident(second, 'i4', [moveTo('slowness', 'resolved')]);
    expect(await readSpans(first, api)).toEqual([
      { status: 'operational', startedAt: startMs, endedAt: startMs + 1000 },
      { status: 'major_outage', startedAt: startMs + 1000, endedAt: startMs + 3000 },
      { status: 'partial_outage', startedAt: startMs + 3000, endedAt: startMs + 4000 },
      { status: 'operational', startedAt: startMs + 4000, endedAt: null },
    ]);
  });

  it('shows a failure during its maintenance, and the maintenance after it', async () => {
    const { first, firstContent } = await openComponentServers(databases);
    const [api = ''] = await createComponents(firstContent, 'API');
    const shown: string[] = [];
    const steps = [
      [
        openEvent('upgrade', 'maintenance', 'scheduled'),
        claim('upgrade', api, ComponentStatus.underMaintenance),
      ],
      [moveTo('upgrade', 'in_progress')],
      [claim('outage', api, ComponentStatus.degradedPerformance)],
      [moveTo('outage', 'resolved')],
      [moveTo('upgrade', 'completed')],
    ];

    for (const [number, statements] of steps.entries()) {
      await writeIncident(first, `s${String(number)}`, statements);
      shown.push((await readComponent(firstContent, api)).shownStatus);
    }

    expect(shown).toEqual([
      ...['operational', 'under_maintenance', 'degraded_performance'],
      ...['under_maintenance', 'operational'],
    ]);
  });
}

/** The test of the list that says why a component shows another status than its own. */
function defineClaimListTests(databases: IStatusStoreDatabases): void {
  it('lists what open incidents and running downtime claim, and nothing else', async () => {
    const { first, firstContent } = await openComponentServers(databases);
    const [api = '', web = ''] = await createComponents(firstContent, 'API', 'Web');
    await writeIncident(first, 'c1', [
      claim('outage', api, ComponentStatus.majorOutage),
      claim('slowness', web, ComponentStatus.partialOutage),
      moveTo('slowness', 'resolved'),
      openEvent('upgrade', 'maintenance', 'in_progress'),
      claim('upgrade', api, ComponentStatus.underMaintenance),
      openEvent('later', 'maintenance', 'scheduled'),
      claim('later', web, ComponentStatus.underMaintenance),
    ]);

    const claims = await firstContent.components.listIncidentClaims('page');

    expect(
      claims.map(({ componentId, incidentId, kind }) => [componentId, incidentId, kind]),
    ).toEqual([
      [api, 'outage', 'incident'],
      [api, 'upgrade', 'maintenance'],
    ]);
  });
}

/** The test of what claims nothing. */
function defineNoClaimTests(databases: IStatusStoreDatabases): void {
  it('claims nothing for a draft, a cancelled downtime or a deleted incident', async () => {
    const { first, firstContent } = await openComponentServers(databases);
    const [api = ''] = await createComponents(firstContent, 'API');

    for (const state of ['draft', 'withdrawn', 'dismissed', 'scheduled', 'cancelled']) {
      const kind = ['scheduled', 'cancelled'].includes(state) ? 'maintenance' : 'incident';
      await writeIncident(first, state, [
        openEvent(state, kind, state),
        claim(state, api, ComponentStatus.majorOutage),
      ]);
    }
    expect(await readSpans(first, api)).toHaveLength(1);

    await writeIncident(first, 'i1', [claim('outage', api, ComponentStatus.majorOutage)]);
    expect((await readComponent(firstContent, api)).shownStatus).toBe('major_outage');
    await writeIncident(first, 'i2', [
      { sql: "DELETE FROM incident WHERE id = 'outage'", values: [] },
    ]);
    expect((await readComponent(firstContent, api)).shownStatus).toBe('operational');
  });
}

/** The tests of a status set by hand. */
function defineOwnStatusTests(databases: IStatusStoreDatabases): void {
  it('keeps the status set by hand beside what incidents claim', async () => {
    const { first, firstContent, secondContent } = await openComponentServers(databases);
    const [api = '', web = ''] = await createComponents(firstContent, 'API', 'Web');
    await writeIncident(first, 'i1', [claim('outage', api, ComponentStatus.partialOutage)]);

    const record = await secondContent.components.change(describeRequest('c1'), api, {
      ownStatus: ComponentStatus.degradedPerformance,
    });
    expect(record).toMatchObject({
      action: 'change',
      target: { kind: 'component', id: api },
      writtenTexts: [{ name: 'ownStatus', text: 'degraded_performance' }],
      replacedTexts: [{ name: 'ownStatus', text: 'operational' }],
    });
    expect((await readComponent(firstContent, api)).shownStatus).toBe('partial_outage');

    await writeIncident(first, 'i2', [moveTo('outage', 'resolved')]);
    expect((await readComponent(firstContent, api)).shownStatus).toBe('degraded_performance');
    expect((await readComponent(firstContent, web)).shownStatus).toBe('operational');
  });

  it('keeps the spans whole when a clock is behind the last change', async () => {
    const { first, firstClock, firstContent, secondContent } =
      await openComponentServers(databases);
    firstClock.nowMs = startMs + 60_000;
    const [api = ''] = await createComponents(firstContent, 'API');

    await secondContent.components.change(describeRequest('c1'), api, {
      ownStatus: ComponentStatus.majorOutage,
    });

    expect(await readSpans(first, api)).toEqual([
      { status: 'operational', startedAt: startMs + 60_000, endedAt: startMs + 60_000 },
      { status: 'major_outage', startedAt: startMs + 60_000, endedAt: null },
    ]);
  });
}

/** The test of a component that leaves the page. */
function defineArchiveTests(databases: IStatusStoreDatabases): void {
  it('keeps an archived component in history', async () => {
    const { first, firstClock, firstContent } = await openComponentServers(databases);
    const [api = '', web = ''] = await createComponents(firstContent, 'API', 'Web');
    await writeIncident(first, 'i1', [claim('outage', api, ComponentStatus.majorOutage)]);
    const spans = await readSpans(first, api);
    firstClock.nowMs = startMs + 1000;

    const request = describeRequest('archive');
    const record = await firstContent.components.archive(request, api);

    expect((await firstContent.components.list('page')).map(({ id }) => id)).toEqual([web]);
    expect(await readComponent(firstContent, api)).toMatchObject({
      name: 'API',
      archivedAt: startMs + 1000,
      shownStatus: 'major_outage',
    });
    expect(await readSpans(first, api)).toEqual(spans);
    expect(await firstContent.components.archive(request, api)).toEqual(record);
    await expect(
      firstContent.components.archive(describeRequest('again'), api),
    ).rejects.toMatchObject({ code: 'Status/TargetMissing' });
    await expect(
      firstContent.components.change(describeRequest('late'), api, { name: 'Gone' }),
    ).rejects.toMatchObject({ code: 'Status/TargetMissing' });

    await writeIncident(first, 'i2', [moveTo('outage', 'resolved')]);
    expect(await readSpans(first, api)).toHaveLength(spans.length + 1);
  });
}

/**
 * The tests of what a component shows (F50, design part 1 §4.3).
 *
 * @param databases - opens the adapter's databases.
 */
export function defineComponentClaimTests(databases: IStatusStoreDatabases): void {
  defineSeveralClaimsTests(databases);
  defineClaimListTests(databases);
  defineNoClaimTests(databases);
  defineOwnStatusTests(databases);
  defineArchiveTests(databases);
}
