import { expect, it } from 'vitest';

import { ChangeTargetKind } from '../enums/change-target-kind.enum.js';
import { ComponentStatus } from '../enums/component-status.enum.js';
import { IncidentImpact } from '../enums/incident-impact.enum.js';
import type { IncidentState } from '../enums/incident-state.enum.js';
import { SignalState } from '../enums/signal-state.enum.js';
import { TemplateKind } from '../enums/template-kind.enum.js';
import type { IContentRequest } from '../interfaces/i-content-request.js';
import type { IStatusClockServices } from '../interfaces/i-status-clock-services.js';
import type { IStatusContentServices } from '../interfaces/i-status-content-services.js';
import type { IStatusModuleParts } from '../interfaces/i-status-module-parts.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import type { IStatusStore } from '../interfaces/i-status-store.js';
import type { IStatusDatabase } from '../ports/status-database.port.js';
import { ComponentStatusService } from '../services/component-status.service.js';
import { createStatusClockServices } from '../status-clock.module.js';
import { createStatusContentServices } from '../status-content.module.js';
import { createStatusStore } from '../status-store.module.js';
import { describeRequest, openComponentServers } from './status-components-fixture.spec-support.js';
import { describeOpening, say } from './status-incidents-fixture.spec-support.js';
import {
  CountingRandom,
  type IStatusStoreDatabases,
  startMs,
} from './status-store-fixture.spec-support.js';

/** One step of a query plan. */
interface IPlanRow {
  detail: string;
}

/**
 * What a statement may go through from end to end: lists it was given or made itself, and the tables that hold a row for
 * each part of the page. Every other table grows with the years.
 */
const readWhole: ReadonlySet<string> = new Set([
  ...['json_each', 'place', 'CONSTANT', 'component', 'componentGroup', 'page', 'signal'],
  ...['part', 'brought', 'event', 'total', 'step', 'rebuilt', 'claim', 'shown'],
]);

/** The indexes that hold only what is open now, so reading one whole is cheap. */
const indexesOfOpenRows: ReadonlySet<string> = new Set(['openClaim', 'openSpan']);

/** Notes every statement that goes to a database. */
function recordStatements(database: IStatusDatabase, texts: Set<string>): IStatusDatabase {
  return {
    readAll: <TRow>(statement: IStatusStatement): Promise<TRow[]> => {
      texts.add(statement.sql);
      return database.readAll<TRow>(statement);
    },
    writeBatch: (statements): Promise<number[]> => {
      for (const { sql } of statements) texts.add(sql);
      return database.writeBatch(statements);
    },
    backUp: (): Promise<Uint8Array> => database.backUp(),
  };
}

/** Uses every method of the components' services. */
async function useComponents(content: IStatusContentServices): Promise<string> {
  const { components, componentGroups, componentOrder } = content;
  const { id } = (await components.create(describeRequest('c1'), { name: 'API' })).target;
  const other = (await components.create(describeRequest('c2'), { name: 'Web' })).target.id;
  await components.change(describeRequest('c3'), id, { startDate: '2026-12-01' });
  const group = await componentGroups.create(describeRequest('g1'), { name: 'EU' });
  await componentGroups.change(describeRequest('g2'), group.target.id, { componentIds: [other] });
  await componentOrder.order(describeRequest('o', 1), null, [id]);
  await componentGroups.delete(describeRequest('g3'), group.target.id);
  await components.archive(describeRequest('c4'), other);
  await components.list('page');
  await componentGroups.list('page');
  return id;
}

/** Uses every method of the incidents' service. */
async function useIncidents(
  { events, incidents }: IStatusContentServices,
  componentId: string,
): Promise<void> {
  const components = [say(componentId, 'major_outage')];
  const [startedAt, displayAt] = [startMs - 2000, startMs - 1000];
  const past = describeOpening('resolved', { startedAt, displayAt, components });
  const { id } = (await incidents.open(describeRequest('i1'), past)).target;
  const open = describeOpening('investigating', { components, updateId: 'firstupdate1' });
  const other = (await incidents.open(describeRequest('i2'), open)).target.id;
  const end = { state: 'resolved' as IncidentState, message: 'Over.' };
  await incidents.update(describeRequest('i3'), other, end);
  await incidents.change(describeRequest('i4'), other, { startedAt });
  await incidents.editUpdate(describeRequest('i5'), other, 'firstupdate1', {
    ...{ message: 'New.', isTellingWanted: false },
  });
  await incidents.preview(describeRequest('p'), past, startMs);
  await events.read('page', other);
  await events.list('page', { states: [end.state], text: 'over', offset: 0, limit: 9 });
  await incidents.delete(describeRequest('i6'), id);
  await incidents.delete(describeRequest('i7'), other);
}

/** Uses every method of the downtime's services. */
async function useDowntime(
  { changeLog, downtimes, downtimeOverlaps }: IStatusContentServices,
  componentId: string,
): Promise<void> {
  const window = { scheduledFor: startMs, scheduledUntil: startMs + 1000 };
  const fields = { ...window, componentIds: [], isReleasingComponents: false };
  const opening = { name: 'Upgrade', message: 'Planned work.', ...fields };
  const { id } = (await downtimes.open(describeRequest('d1'), opening)).target;
  await downtimeOverlaps.listOverlaps('page', fields, id);
  await downtimes.change(describeRequest('d2'), id, {
    ...{ scheduledUntil: startMs + 2000, componentIds: [componentId] },
  });
  const start = { state: 'in_progress' as IncidentState, message: 'It starts.' };
  await downtimes.update(describeRequest('d3'), id, start);
  const end = { state: 'completed' as IncidentState, updateId: 'endofdowntim' };
  await downtimes.update(describeRequest('d4'), id, end);
  await downtimes.editUpdate(describeRequest('d5'), id, 'endofdowntim', { message: 'Done.' });
  await downtimes.delete(describeRequest('d6'), id);
  const target = { kind: ChangeTargetKind.incident, id };
  await changeLog.hasChange({ id: 'd1', pageId: 'page', target });
}

/** Lets the monitor make a draft, and finds what the team should hear of it. */
async function useDrafts(
  { outsideWrites }: IStatusStore,
  { draftNotices, drafts }: IStatusClockServices,
  componentId: string,
): Promise<void> {
  await outsideWrites.write([
    {
      sql: `INSERT INTO signal (componentId, state, failingSince) VALUES (?1, '${SignalState.failing}', ?2)`,
      values: [componentId, startMs - 9000],
    },
  ]);
  await drafts.followSignals('page', []);
  const notices = await draftNotices.listNotices('page', []);
  expect(notices).toHaveLength(1);
}

/** Notes that readers see all of the page, so that no notice waits for it. */
const showRevision: IStatusStatement = {
  sql: "INSERT INTO publication (pageId, publisherId, publishedRevision) VALUES ('page', 'test', 1000000)",
  values: [],
};

/** Uses every method of the clock's services, on downtime whose start is due. */
async function useClock(
  store: IStatusStore,
  content: IStatusContentServices,
  parts: IStatusModuleParts,
  componentId: string,
): Promise<void> {
  const gate = { isCaughtUp: (): Promise<boolean> => Promise.resolve(true) };
  const clockwork = createStatusClockServices(store, gate, parts);
  await useDrafts(store, clockwork, componentId);
  const window = { scheduledFor: startMs - 2000, scheduledUntil: startMs - 1000 };
  const opening = {
    name: 'Late',
    message: 'Planned work.',
    ...window,
    componentIds: [componentId],
  };
  await content.downtimes.open(describeRequest('t1'), opening);
  const { downtimeNotices, incidentReminders, noticeRelease, timeSteps, waitingSteps } = clockwork;
  await timeSteps.takeDueSteps('page');
  await waitingSteps.listNotices('page');
  await downtimeNotices.listSoon('page');
  await downtimeNotices.listHeld('page');
  await downtimeNotices.listMissed('page');
  await incidentReminders.listNotices('page');
  await store.outsideWrites.write([showRevision]);
  await noticeRelease.releaseDue('page');
}

/** Imports something of every kind twice, the second time with other texts. */
async function useImports({
  componentDayImports,
  componentImports,
  eventImports,
  pageImports,
  templateImports,
}: IStatusContentServices): Promise<void> {
  for (const [run, name] of ['Before', 'After'].entries()) {
    const ask = (part: string): IContentRequest => describeRequest(`${part}${String(run)}`);
    const times = { createdAtMs: 1, updatedAtMs: 1, position: run, description: null };
    await pageImports.write(ask('ip'), { headline: name });
    await componentImports.writeGroups(ask('ig'), [{ ...times, id: 'group0000001', name }]);
    await componentImports.writeComponents(ask('ic'), [
      {
        ...{ ...times, id: 'component001', name, groupId: 'group0000001' },
        ...{ startDate: run === 0 ? '2026-12-02' : '2026-12-01', ownStatusSinceMs: startMs },
        ownStatus: run === 0 ? ComponentStatus.operational : ComponentStatus.majorOutage,
        ...{ isUptimeShown: true, isShownOnlyWhenDegraded: false },
      },
    ]);
    await componentDayImports.write(ask('id'), [
      { componentId: 'component001', day: '2026-12-10', majorSeconds: run, partialSeconds: 0 },
    ]);
    const { majorOutage: newStatus, operational: oldStatus } = ComponentStatus;
    const components = [{ id: 'component001', oldStatus, newStatus, isSaid: true }];
    const event = {
      ...{ name, impact: IncidentImpact.none, impactOverride: null, metadataJson: null },
      ...{ createdAt: 1, updatedAt: 1 },
    };
    const update = { body: name, displayAt: 1, createdAt: 1, components };
    await eventImports.writeIncidents(ask('ii'), [
      {
        ...{ ...event, id: 'imported0001', startedAt: 1, postmortem: null },
        updates: [{ ...update, id: 'importedupd1', state: 'investigating' as IncidentState }],
      },
    ]);
    await templateImports.write(ask('it'), [
      {
        ...{ id: 'template0001', name, title: name, body: name, isTold: true, componentIds: [] },
        ...{ kind: TemplateKind.incident, state: 'investigating' as IncidentState },
      },
    ]);
  }
}

/** Uses every method that reads or writes what the page shows. */
async function useEverything(
  store: IStatusStore,
  content: IStatusContentServices,
  parts: IStatusModuleParts,
): Promise<void> {
  const componentId = await useComponents(content);
  await useIncidents(content, componentId);
  await useDowntime(content, componentId);
  await useClock(store, content, parts, componentId);
  await useImports(content);
}

/** Finds the steps of a statement's plan that go through a growing table from end to end. */
async function findCostlyScans(database: IStatusDatabase, sql: string): Promise<string[]> {
  const placeholders = [...sql.matchAll(/\?(\d+)/g)].map(([, number]) => Number(number));
  const values = Array.from({ length: Math.max(0, ...placeholders) }, () => null);
  const plan = await database.readAll<IPlanRow>({ sql: `EXPLAIN QUERY PLAN ${sql}`, values });
  return plan.map(({ detail }) => detail).filter(isCostlyScan);
}

/** @returns whether a step of a plan is such a scan. What stands in brackets, the statement made itself. */
function isCostlyScan(detail: string): boolean {
  const scan = /^SCAN (\w+)(?: USING (?:COVERING )?INDEX (\w+))?/.exec(detail);
  if (scan === null) return false;
  const [, table = '', index = ''] = scan;
  return !readWhole.has(table) && !indexesOfOpenRows.has(index);
}

/**
 * The test of what the statements cost on a page with years of history (F50, design part 3 §18): a full scan is quick in
 * every other test and stops the server later.
 *
 * @param databases - opens the adapter's databases.
 */
export function defineQueryPlanTests(databases: IStatusStoreDatabases): void {
  it('reads no table that grows from end to end', async () => {
    const { database, firstClock } = await openComponentServers(databases);
    const parts = { clock: firstClock, random: new CountingRandom(5) };
    const texts = new Set<string>();
    const store = createStatusStore(recordStatements(database, texts), parts);
    const content = createStatusContentServices(store, parts);
    await useEverything(store, content, parts);

    const scans: string[] = [];
    for (const sql of texts) {
      const costly = await findCostlyScans(database, sql);
      scans.push(...costly.map((detail) => `${detail} in ${sql}`));
    }

    expect([...texts].filter((sql) => sql.startsWith('INSERT INTO delivery'))).toHaveLength(1);
    expect(scans).toEqual([]);
  });

  it('finds the open claims of a page without going through the closed ones (task 1805)', async () => {
    const { database } = await openComponentServers(databases);
    const statuses = new ComponentStatusService(new CountingRandom(5));

    const details: string[] = [];
    for (const { sql, values } of statuses.toSpanStatements('page', startMs)) {
      const plan = await database.readAll<IPlanRow>({ sql: `EXPLAIN QUERY PLAN ${sql}`, values });
      details.push(...plan.map(({ detail }) => detail));
    }

    // `earlier` is the search for the last moment of one component.
    const claimSteps = details.filter((detail) => /^(?:SCAN|SEARCH) componentClaim /.test(detail));
    expect(claimSteps).not.toEqual([]);
    expect(claimSteps.filter((detail) => !detail.includes('INDEX openClaim'))).toEqual([]);
  });
}
