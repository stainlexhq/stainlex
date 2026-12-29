import { expect, it } from 'vitest';

import { ComponentStatus } from '../enums/component-status.enum.js';
import type { IncidentState } from '../enums/incident-state.enum.js';
import { LocalTimeService } from '../services/local-time.service.js';
import { UptimeService } from '../services/uptime.service.js';
import { UptimeDayService } from '../services/uptime-day.service.js';
import {
  createComponents,
  describeRequest,
  type IShownSpan,
  openComponentServers,
  readSpans,
} from './status-components-fixture.spec-support.js';
import {
  countRows,
  describeOpening,
  expectRefused,
  requestAs,
  requireRead,
  say,
} from './status-incidents-fixture.spec-support.js';
import { type IStatusStoreDatabases, startMs } from './status-store-fixture.spec-support.js';

/** @returns the moment some hours after the clocks' start. */
function hour(number: number): number {
  return startMs + number * 3_600_000;
}

/** @returns a span from one hour to another. */
function span(status: `${ComponentStatus}`, from: number, to: number | null): IShownSpan {
  return {
    status: status as ComponentStatus,
    startedAt: hour(from),
    endedAt: to === null ? null : hour(to),
  };
}

/** The tests of past incidents. */
function defineBackfillTests(databases: IStatusStoreDatabases): void {
  it('counts a backfilled incident in uptime and tells nobody', async () => {
    const { first, firstClock, firstContent } = await openComponentServers(databases);
    const [api = ''] = await createComponents(firstContent, 'API');
    firstClock.nowMs = hour(24);

    const opening = describeOpening('resolved', {
      ...{ startedAt: hour(2), displayAt: hour(5) },
      components: [say(api, 'partial_outage')],
    });
    const { target } = await firstContent.incidents.open(requestAs('token', 'past'), opening);

    expect(await readSpans(first, api)).toEqual([
      span('operational', 0, 2),
      span('partial_outage', 2, 5),
      span('operational', 5, null),
    ]);
    expect(await requireRead(firstContent, target.id)).toMatchObject({
      ...{ state: 'resolved', isBackfilled: true, impact: 'major' },
      ...{ startedAt: hour(2), resolvedAt: hour(5), createdAt: hour(24), publishedAt: hour(24) },
      updates: [{ components: [{ oldStatus: 'partial_outage', newStatus: 'operational' }] }],
    });
    expect(await countRows(first, 'incidentUpdate', 'isTold = 1')).toBe(0);
    // Three of the day's 24 hours at 30%.
    const history = { startDate: null, spans: await readSpans(first, api), storedDays: [] };
    const day = { date: '2026-12-29', startsAt: hour(0), endsAt: hour(24) };
    const days = new UptimeDayService().workOutDays(history, [day]);
    expect(new UptimeService().workOutPercent(days)).toBe(96.25);

    const reopening = { state: 'investigating' as IncidentState, message: 'It is back.' };
    await firstContent.incidents.update(describeRequest('again'), target.id, reopening);
    expect((await requireRead(firstContent, target.id)).isBackfilled).toBe(false);
  });
}

/** The tests of an incident from before its component's record. */
function defineGapTests(databases: IStatusStoreDatabases): void {
  it('knows nothing between a past incident and the record of its component', async () => {
    const { first, firstClock, firstContent } = await openComponentServers(databases);
    const [api = ''] = await createComponents(firstContent, 'API');
    firstClock.nowMs = hour(24);
    const threeWeeksEarlier = -21 * 24;

    const opening = describeOpening('resolved', {
      ...{ startedAt: hour(threeWeeksEarlier), displayAt: hour(threeWeeksEarlier + 1) },
      components: [say(api, 'major_outage')],
    });
    await firstContent.incidents.open(describeRequest('past'), opening);

    const spans = await readSpans(first, api);
    expect(spans).toEqual([
      span('major_outage', threeWeeksEarlier, threeWeeksEarlier + 1),
      span('operational', 0, null),
    ]);
    const days = new LocalTimeService(firstClock).cutLatestDays(23, hour(24) - 1, 'UTC');
    const known = new UptimeDayService()
      .workOutDays({ startDate: null, spans, storedDays: [] }, days)
      .map(({ date, state }) => [date, state]);
    expect(known).toEqual([
      ['2026-12-07', null],
      ['2026-12-08', 'major_outage'],
      ...days.slice(2, -1).map(({ date }) => [date, null]),
      ['2026-12-29', 'operational'],
    ]);
  });

  it('fills the gap when a person sets a start date before it', async () => {
    const { first, firstContent } = await openComponentServers(databases);
    const [api = ''] = await createComponents(firstContent, 'API');
    const opening = describeOpening('resolved', {
      ...{ startedAt: hour(-48), displayAt: hour(-47) },
      components: [say(api, 'major_outage')],
    });
    await firstContent.incidents.open(describeRequest('past'), opening);
    const { components } = firstContent;

    await expectRefused([
      [
        'startDateAfterDowntime',
        components.change(describeRequest('x'), api, { startDate: '2026-12-28' }),
      ],
    ]);
    await components.change(describeRequest('s'), api, { startDate: '2026-12-26' });

    expect(await readSpans(first, api)).toEqual([
      span('operational', -72, -48),
      span('major_outage', -48, -47),
      span('operational', -47, null),
    ]);
  });
}

/** The test of claims that meet in the past. */
function defineMeetingTests(databases: IStatusStoreDatabases): void {
  it('shows the worst status where a past incident meets others, one that was deleted too', async () => {
    const { first, firstClock, firstContent } = await openComponentServers(databases);
    const { components, incidents } = firstContent;
    const { target: api } = await components.create(describeRequest('c'), {
      ...{ name: 'API', ownStatus: ComponentStatus.degradedPerformance },
    });
    firstClock.nowMs = hour(4);
    const outage = { components: [say(api.id, 'major_outage')] };
    const { target: deleted } = await incidents.open(
      describeRequest('i'),
      describeOpening('investigating', outage),
    );
    firstClock.nowMs = hour(6);
    await incidents.delete(describeRequest('d'), deleted.id);
    firstClock.nowMs = hour(24);

    const opening = describeOpening('resolved', {
      ...{ startedAt: hour(3), displayAt: hour(8), updateId: 'theendtheend' },
      components: [say(api.id, 'partial_outage')],
    });
    const { target: past } = await incidents.open(describeRequest('past'), opening);
    expect(await readSpans(first, api.id)).toEqual([
      span('degraded_performance', 0, 3),
      span('partial_outage', 3, 4),
      span('major_outage', 4, 6),
      span('partial_outage', 6, 8),
      span('degraded_performance', 8, null),
    ]);

    const end = { displayAt: hour(5) };
    await incidents.editUpdate(describeRequest('e'), past.id, 'theendtheend', end);
    expect(await readSpans(first, api.id)).toEqual([
      span('degraded_performance', 0, 3),
      span('partial_outage', 3, 4),
      span('major_outage', 4, 6),
      span('degraded_performance', 6, null),
    ]);
  });
}

/** The tests of drafts that are published later. */
function defineDraftTests(databases: IStatusStoreDatabases): void {
  it('counts a published draft from its first failure', async () => {
    const { first, firstClock, firstContent } = await openComponentServers(databases);
    const [api = ''] = await createComponents(firstContent, 'API');
    const draft = { startedAt: hour(1), components: [say(api, 'partial_outage')] };
    firstClock.nowMs = hour(2);
    const { target } = await firstContent.incidents.open(
      requestAs('monitor', 'd'),
      describeOpening('draft', draft),
    );
    expect(await readSpans(first, api)).toEqual([span('operational', 0, null)]);

    firstClock.nowMs = hour(3);
    const state = 'investigating' as IncidentState;
    await firstContent.incidents.update(describeRequest('p'), target.id, { state });

    expect(await readSpans(first, api)).toEqual([
      span('operational', 0, 1),
      span('partial_outage', 1, null),
    ]);
  });

  it('publishes a withdrawn draft as a past incident that ended when the checks passed', async () => {
    const { first, firstClock, firstContent } = await openComponentServers(databases);
    const { incidents } = firstContent;
    const [api = ''] = await createComponents(firstContent, 'API');
    const draft = { startedAt: hour(1), components: [say(api, 'partial_outage')] };
    firstClock.nowMs = hour(2);
    const { id } = (
      await incidents.open(requestAs('monitor', 'd'), describeOpening('draft', draft))
    ).target;
    firstClock.nowMs = hour(4);
    const withdrawal = { state: 'withdrawn' as IncidentState, displayAt: hour(3) };
    await incidents.update(requestAs('monitor', 'w'), id, withdrawal);

    firstClock.nowMs = hour(24);
    const publishing = { state: 'resolved' as IncidentState, message: 'It failed for two hours.' };
    await incidents.update(describeRequest('p'), id, publishing);

    expect(await requireRead(firstContent, id)).toMatchObject({
      ...{ state: 'resolved', isBackfilled: true, resolvedAt: hour(3) },
    });
    expect(await readSpans(first, api)).toEqual([
      span('operational', 0, 1),
      span('partial_outage', 1, 3),
      span('operational', 3, null),
    ]);
  });
}

/** The test of times that are corrected. */
function defineCorrectionTests(databases: IStatusStoreDatabases): void {
  it('moves the downtime with the start and the end of an incident', async () => {
    const { first, firstClock, firstContent } = await openComponentServers(databases);
    const { incidents } = firstContent;
    const [api = ''] = await createComponents(firstContent, 'API');
    firstClock.nowMs = hour(4);
    const opening = describeOpening('investigating', { components: [say(api, 'major_outage')] });
    const { id } = (await incidents.open(describeRequest('i'), opening)).target;
    firstClock.nowMs = hour(9);
    const end = { state: 'resolved' as IncidentState, message: 'Over.', updateId: 'theendtheend' };
    await incidents.update(describeRequest('r'), id, end);

    const record = await incidents.change(describeRequest('s'), id, { startedAt: hour(3) });
    const edit = { displayAt: hour(6) };
    await incidents.editUpdate(describeRequest('e'), id, 'theendtheend', edit);

    expect(record.replacedTexts).toEqual([{ name: 'startedAt', text: '2026-12-29T04:00:00.000Z' }]);
    expect(await readSpans(first, api)).toEqual([
      span('operational', 0, 3),
      span('major_outage', 3, 6),
      span('operational', 6, null),
    ]);
    expect((await requireRead(firstContent, id)).resolvedAt).toBe(hour(6));
  });
}

/** The tests of updates that come late. */
function defineLateTests(databases: IStatusStoreDatabases): void {
  it('puts a late update in its place, and works out the state from the whole timeline', async () => {
    const { first, firstClock, firstContent } = await openComponentServers(databases);
    const { incidents } = firstContent;
    const [api = ''] = await createComponents(firstContent, 'API');
    firstClock.nowMs = hour(1);
    const opening = describeOpening('investigating', { components: [say(api, 'major_outage')] });
    const { id } = (await incidents.open(describeRequest('i'), opening)).target;
    firstClock.nowMs = hour(6);
    const end = { state: 'resolved' as IncidentState, message: 'Over.' };
    await incidents.update(describeRequest('r'), id, end);

    await incidents.update(requestAs('emergency', 'late'), id, {
      ...{ state: 'monitoring' as IncidentState, message: 'Better.', displayAt: hour(2) },
      components: [say(api, 'degraded_performance')],
    });

    const incident = await requireRead(firstContent, id);
    expect(incident).toMatchObject({ state: 'resolved', monitoringAt: hour(2) });
    const story = incident.updates.map(({ body, components }) => [body, components[0]?.oldStatus]);
    expect(story).toEqual([
      ['We are looking.', 'operational'],
      ['Better.', 'major_outage'],
      ['Over.', 'degraded_performance'],
    ]);
    expect(await readSpans(first, api)).toEqual([
      span('operational', 0, 1),
      span('major_outage', 1, 2),
      span('degraded_performance', 2, 6),
      span('operational', 6, null),
    ]);
  });

  it('puts an update last when a server with a faster clock wrote the one before', async () => {
    const { firstClock, firstContent, secondContent } = await openComponentServers(databases);
    firstClock.nowMs = hour(1);
    const opening = describeOpening('investigating');
    const { id } = (await firstContent.incidents.open(describeRequest('i'), opening)).target;

    const end = { state: 'resolved' as IncidentState, message: 'Over.' };
    await secondContent.incidents.update(describeRequest('r'), id, end);

    expect(await requireRead(firstContent, id)).toMatchObject({
      ...{ state: 'resolved', resolvedAt: hour(1) },
    });
  });
}

/** The test of times that cannot be. */
function defineRefusedTimeTests(databases: IStatusStoreDatabases): void {
  it('refuses a time that is still to come or does not fit the others', async () => {
    const { firstClock, firstContent } = await openComponentServers(databases);
    const { incidents } = firstContent;
    firstClock.nowMs = hour(4);
    const parts = { startedAt: hour(0), updateId: 'firstupdate1' };
    const opening = describeOpening('investigating', parts);
    const { id } = (await incidents.open(describeRequest('i'), opening)).target;
    firstClock.nowMs = hour(9);
    const message = 'More.';
    await incidents.update(describeRequest('u'), id, { message, updateId: 'secondupdate' });
    const request = describeRequest('x');
    const edit = (updateId: string, displayAt: number): Promise<unknown> =>
      incidents.editUpdate(request, id, updateId, { displayAt });
    const tomorrow = hour(24);
    await expectRefused([
      ['timeInFuture', incidents.update(request, id, { message, displayAt: tomorrow })],
      ['timeInFuture', incidents.change(request, id, { startedAt: tomorrow })],
      [
        'timeInFuture',
        incidents.open(request, describeOpening('identified', { displayAt: tomorrow })),
      ],
      ['timeInFuture', edit('secondupdate', tomorrow)],
      ['timeOutOfOrder', incidents.update(request, id, { message, displayAt: hour(3) })],
      ['timeOutOfOrder', incidents.change(request, id, { startedAt: hour(5) })],
      ['timeOutOfOrder', edit('firstupdate1', hour(-1))],
      ['timeOutOfOrder', edit('firstupdate1', hour(9))],
      ['timeOutOfOrder', edit('secondupdate', hour(4))],
    ]);
  });
}

/**
 * The tests of times in the past (F50, SP-44; design part 2 §7 and §8.4). The random sequences of the components test the
 * same against a slow model.
 *
 * @param databases - opens the adapter's databases.
 */
export function defineIncidentPastTests(databases: IStatusStoreDatabases): void {
  defineBackfillTests(databases);
  defineGapTests(databases);
  defineMeetingTests(databases);
  defineDraftTests(databases);
  defineCorrectionTests(databases);
  defineLateTests(databases);
  defineRefusedTimeTests(databases);
}
