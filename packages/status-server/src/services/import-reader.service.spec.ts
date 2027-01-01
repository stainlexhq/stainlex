import { readdir, readFile } from 'node:fs/promises';
import type { IncomingMessage } from 'node:http';
import { dirname, join } from 'node:path';

import { importKeptMs, RetentionService } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { importRules } from '../constants/import-rules.constant.js';
import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import { ImportItemState } from '../enums/import-item-state.enum.js';
import { ImportOutcome } from '../enums/import-outcome.enum.js';
import { ImportSource } from '../enums/import-source.enum.js';
import { ImportSubject } from '../enums/import-subject.enum.js';
import { SourceProblem } from '../enums/source-problem.enum.js';
import { ImportUnderWayException } from '../exceptions/import-under-way.exception.js';
import type { IStatuspageComponent } from '../interfaces/i-statuspage-component.js';
import { ImportWorld } from '../test-support/import-world.spec-support.js';
import {
  type IStandInAccount,
  type IStandInAnswer,
  readRecordedAccount,
  standInKey,
} from '../test-support/statuspage-stand-in.spec-support.js';

let world: ImportWorld;

beforeEach(async () => {
  world = await ImportWorld.open();
});

afterEach(() => world.close());

/** Starts again with an empty database and another account. */
async function openWith(account: IStandInAccount): Promise<void> {
  await world.close();
  world = await ImportWorld.open(account);
}

/** What no file and no address may be called. */
const unusableIds = ['K3J9X2M1Q8ZP', 'short', 'a'.repeat(60), '../../index.html'];

/** @returns copies of a row, each with an id of its own. */
function repeat<TRow extends { id: string }>(
  row: TRow | undefined,
  count: number,
  prefix: string,
): TRow[] {
  if (row === undefined) throw new Error('There is no row to repeat.');
  return Array.from({ length: count }, (_value, place) => ({
    ...row,
    id: `${prefix}${String(place).padStart(12 - prefix.length, '0')}`,
  }));
}

/** @returns the recorded account with a component that was down on the day of the recording. */
function readAccountWithDowntime(): IStandInAccount {
  const account = readRecordedAccount();
  const old = account.components.find(({ start_date }) => start_date === '2025-01-15');
  return { ...account, downtime: new Map([[`${old?.id ?? ''}/2026-12-30`, 273]]) };
}

describe('ImportReaderService (F50, task 1801)', () => {
  it('reads the whole recorded account', async () => {
    const { account, paths } = world.statuspage;

    const { importId, isComplete } = await world.read();

    expect(isComplete).toBe(true);
    const lists = new Map<ImportItemKind, ReadonlyArray<{ id: string }>>([
      [ImportItemKind.page, [account.page]],
      [ImportItemKind.component, account.components],
      [ImportItemKind.componentGroup, account.groups],
      [ImportItemKind.incident, account.incidents],
      [ImportItemKind.template, account.templates],
      [ImportItemKind.metric, account.metrics],
      [ImportItemKind.activeSubscriber, account.active],
      [ImportItemKind.quarantinedSubscriber, account.quarantined],
      [ImportItemKind.unsubscribed, account.unsubscribed],
    ]);
    for (const [kind, rows] of lists) {
      const read = await world.listAll(importId, kind);
      const byId = [...rows].sort((left, right) => (left.id < right.id ? -1 : 1));
      expect(rows, kind).not.toHaveLength(0);
      expect(
        read.map(({ document }) => document),
        kind,
      ).toEqual(byId);
    }
    const [counts] = await world.listAll(importId, ImportItemKind.subscriberCounts);
    expect(counts?.document).toEqual(account.counts);
    expect(await world.listAll(importId, ImportItemKind.unusableId)).toEqual([]);
    // Those that are not over, each with the switches that the list leaves out.
    const open = await world.listAll(importId, ImportItemKind.openMaintenance);
    expect(open.map(({ document }) => document?.status).sort()).toEqual([
      ...['in_progress', 'scheduled', 'verifying'],
    ]);
    expect(
      open.every(({ document }) => document?.auto_transition_to_maintenance_state === true),
    ).toBe(true);
    // People who never confirmed are counted, not read.
    expect(paths.filter((path) => /state=(all|unconfirmed)/.test(path))).toEqual([]);
  });

  it('leaves behind what has an id that no address can have, names it, and reads on', async () => {
    const recorded = readRecordedAccount();
    const withIds = <TRow extends { id: string }>([row]: TRow[], name: string): TRow[] => {
      if (row === undefined) throw new Error('None.');
      return unusableIds.map((id) => ({ ...row, id, name: `${name} ${id}` }));
    };
    const account: IStandInAccount = {
      ...recorded,
      // A whole page of them is not the end of the list.
      components: [
        ...Array.from({ length: 25 }, () => withIds(recorded.components, 'Part')).flat(),
        ...recorded.components,
      ],
      groups: [...withIds(recorded.groups, 'Group'), ...recorded.groups],
      incidents: [...withIds(recorded.incidents, 'Outage'), ...recorded.incidents],
      templates: [...withIds(recorded.templates, 'Template'), ...recorded.templates],
      active: [...withIds(recorded.active, 'Person'), ...recorded.active],
      quarantined: [...withIds(recorded.quarantined, 'Person'), ...recorded.quarantined],
      // Whoever has left stays out whatever their id is: it names nothing here.
      unsubscribed: [...withIds(recorded.unsubscribed, 'Person'), ...recorded.unsubscribed],
    };
    await openWith(account);

    const { importId, isComplete } = await world.read();

    expect(isComplete).toBe(true);
    for (const [kind, rows] of [
      [ImportItemKind.component, recorded.components],
      [ImportItemKind.componentGroup, recorded.groups],
      [ImportItemKind.incident, recorded.incidents],
      [ImportItemKind.template, recorded.templates],
      [ImportItemKind.activeSubscriber, recorded.active],
      [ImportItemKind.quarantinedSubscriber, recorded.quarantined],
      [ImportItemKind.unsubscribed, account.unsubscribed],
    ] as const) {
      const read = await world.listAll(importId, kind);
      expect(read.map(({ externalId }) => externalId).sort(), kind).toEqual(
        rows.map(({ id }) => id).sort(),
      );
    }
    const report = await world.previews.createReport(importId);
    const line = report?.lines.find(({ subject }) => subject === ImportSubject.unusableIds);
    expect(line).toMatchObject({ outcome: ImportOutcome.left, count: 24 });
    expect([line?.title, ...(line?.names ?? [])].join()).toMatch(/24 things.*(Part|Group|Outage)/);
    expect(JSON.stringify(line)).not.toContain('@');

    // All the rest comes over, and every key of the page can be written.
    await world.importAll();
    const keys = [...(await world.publish()).keys()];
    for (const id of unusableIds) expect(keys.filter((key) => key.includes(id))).toEqual([]);
    expect(keys.some((key) => key.startsWith('incidents/'))).toBe(true);
  }, 60_000);

  it('leaves an incident and a maintenance behind of which an update has such an id', async () => {
    const account = readRecordedAccount();
    const events = [
      account.incidents.find(({ scheduled_for }) => scheduled_for === null),
      account.incidents.find(
        ({ scheduled_for, status }) => scheduled_for !== null && status === 'scheduled',
      ),
    ].filter((event) => event !== undefined);
    expect(events).toHaveLength(2);
    for (const { incident_updates } of events) {
      const [update] = incident_updates;
      if (update === undefined) throw new Error('None.');
      update.id = '../../index.html';
    }
    await openWith(account);

    const { importId } = await world.read();

    const read = await world.listAll(importId, ImportItemKind.incident);
    expect(read).toHaveLength(account.incidents.length - 2);
    const open = await world.listAll(importId, ImportItemKind.openMaintenance);
    expect(open.map(({ externalId }) => externalId)).not.toContain(events[1]?.id);
    const report = await world.previews.createReport(importId);
    const line = report?.lines.find(({ subject }) => subject === ImportSubject.unusableIds);
    expect(line?.count).toBe(2);
    expect([...(line?.names ?? [])].sort()).toEqual(events.map(({ name }) => name).sort());
  });

  it('continues where it stopped', async () => {
    await openWith(readAccountWithDowntime());
    await world.read();
    const wholeRows = await world.readRows();
    const wholePaths = [...world.statuspage.paths].sort();
    expect(wholePaths.length).toBeGreaterThan(25);
    expect(new Set(wholePaths).size).toBe(wholePaths.length);

    await openWith(readAccountWithDowntime());
    let isComplete = false;
    let turnCount = 0;
    while (!isComplete) {
      // Each reader is a new one, as after a restart. It stops while its second answer is on the way.
      const stop = new AbortController();
      let count = 0;
      world.onRequest = (): void => {
        count += 1;
        if (count === 2) stop.abort();
      };
      ({ isComplete } = await world.read(stop.signal));
      turnCount += 1;
      expect(turnCount).toBeLessThan(wholePaths.length + 5);
    }

    expect(turnCount).toBeGreaterThan(20);
    expect(await world.readRows()).toEqual(wholeRows);
    const { paths } = world.statuspage;
    expect([...new Set(paths)].sort()).toEqual(wholePaths);
    // Each stop cost the one request that was under way.
    expect(paths.length - wholePaths.length).toBeLessThanOrEqual(turnCount - 1);

    // A reader that has just started does not know when the one before it asked last.
    const { requestTimes } = world;
    const gaps = requestTimes.slice(1).map((time, place) => time - (requestTimes[place] ?? 0));
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(1_000);

    // What is read is not read again.
    world.onRequest = (): void => undefined;
    const pathCount = paths.length;
    expect((await world.read()).isComplete).toBe(true);
    expect(paths).toHaveLength(pathCount);
  });

  it('reads lists again after more than an hour, and no day that is over', async () => {
    const stop = new AbortController();
    const isUptime = (path: string): boolean => path.includes('/uptime');
    const { paths } = world.statuspage;
    world.onRequest = (path): void => {
      if (isUptime(path) && paths.filter(isUptime).length === 3) stop.abort();
    };
    await world.read(stop.signal);
    const askedBefore = paths.filter(isUptime);
    world.onRequest = (): void => undefined;
    world.access.clock.advance(2 * 3_600_000);
    paths.length = 0;

    const { isComplete } = await world.read();

    expect(isComplete).toBe(true);
    expect(paths.some((path) => path.includes('/incidents?'))).toBe(true);
    // The third question was cut off, so it is asked once more.
    const askedAgain = paths.filter(isUptime);
    expect(askedAgain.filter((path) => askedBefore.slice(0, 2).includes(path))).toEqual([]);
    expect(askedAgain).toContain(askedBefore[2]);
  });

  it('goes on after a crash between an answer and its rows', async () => {
    await openWith(readAccountWithDowntime());
    await world.read();
    const wholeRows = await world.readRows();
    await openWith(readAccountWithDowntime());
    const { outsideWrites } = world.access.server.store;
    const write = outsideWrites.write.bind(outsideWrites);
    let writeCount = 0;
    let failureCount = 0;
    vi.spyOn(outsideWrites, 'write').mockImplementation((statements) => {
      if (!statements.some(({ sql }) => sql.includes('INTO importItem'))) return write(statements);
      writeCount += 1;
      if (writeCount % 3 > 0) return write(statements);
      failureCount += 1;
      return Promise.reject(new Error('The disk is full.'));
    });

    let isComplete = false;
    while (!isComplete) {
      isComplete = await world.read().then(
        (reading) => reading.isComplete,
        () => false,
      );
    }

    expect(await world.readRows()).toEqual(wholeRows);
    const { paths } = world.statuspage;
    expect(failureCount).toBeGreaterThan(5);
    expect(paths.length - new Set(paths).size).toBeLessThanOrEqual(failureCount);
  });

  it('never stores or prints the key', async () => {
    const { statuspage, access } = world;
    const messages: string[] = [];
    // The import writes no log: what it says is in its errors.
    for (const status of [200, 400, 401, 403, 404, 422, 429, 500]) {
      // The worst a server can do: it sends back what it was sent.
      statuspage.answerFirst = (path, request: IncomingMessage): IStandInAnswer | null =>
        path.includes('/uptime')
          ? { status, body: `${JSON.stringify(request.headers)}${status === 200 ? ',' : ''}` }
          : null;
      const failure = await world.read().then(
        () => null,
        (error: unknown) => error as Error,
      );
      if (failure !== null) {
        messages.push(failure.message, failure.stack ?? '', JSON.stringify(failure));
      }
    }
    statuspage.answerFirst = (): null => null;
    expect((await world.read()).isComplete).toBe(true);

    expect(messages.filter((message) => message.includes('Statuspage')).length).toBeGreaterThan(5);
    for (const message of messages) expect(message).not.toContain(standInKey);
    // The files of the database hold no byte of it, neither in a row nor in what was written over.
    const [file] = await access.server.database.readAll<{ file: string }>({
      sql: "SELECT file FROM pragma_database_list WHERE name = 'main'",
      values: [],
    });
    const folder = dirname(file?.file ?? '');
    const names = await readdir(folder);
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) {
      expect((await readFile(join(folder, name))).includes(standInKey), name).toBe(false);
    }
  });

  it('deletes the staging rows at the end or after seven days', async () => {
    const { access, staging, statuspage } = world;
    const { clock, server } = access;
    const { importId } = await world.read();
    expect(await world.readRows()).not.toHaveLength(0);
    await staging.discard(importId);
    expect(await world.readRows()).toEqual([]);

    const stop = new AbortController();
    world.onRequest = (path): void => {
      if (path.includes('unsubscribed')) stop.abort();
    };
    const begunAtMs = clock.now().getTime();
    const stopped = await world.read(stop.signal);
    expect(stopped.isComplete).toBe(false);
    const rowCount = (await world.readRows()).length;
    const retention = new RetentionService(server.store, clock);

    clock.advance(begunAtMs + importKeptMs - 1 - clock.now().getTime());
    await retention.deleteOldRows('page');
    expect(await world.readRows()).toHaveLength(rowCount);

    // Its last rows are younger than seven days, but half an import is of no use: it goes as a whole.
    clock.advance(1);
    const next = await staging.open(statuspage.account.page.id, ImportSource.statuspage);
    expect(next).not.toBe(stopped.importId);
    await retention.deleteOldRows('page');
    expect(await world.readRows()).toHaveLength(1);
    expect(await staging.findWaiting(next, ImportItemKind.import)).not.toBeNull();
  });

  it('finds the downtime of each day with few requests', async () => {
    const account = readRecordedAccount();
    const [old, young, today, hidden, group] = repeat(account.components[0], 5, 'c').map(
      (component): IStatuspageComponent => ({ ...component, start_date: '2020-01-01' }),
    );
    if (!old || !young || !today || !hidden || !group) throw new Error('A component is missing.');
    young.start_date = '2026-12-20';
    today.start_date = '2026-12-31';
    hidden.showcase = false;
    group.group = true;
    const components = [old, young, today, hidden, group];
    const downtime = new Map([
      [`${old.id}/2026-10-01`, 5],
      [`${old.id}/2026-10-02`, 60],
      [`${old.id}/2026-11-15`, 3_600],
      [`${old.id}/2026-12-30`, 1],
      [`${old.id}/2026-12-31`, 900],
    ]);
    await openWith({ ...account, components, downtime });

    const { importId } = await world.read();

    const ranges = (await world.listAll(importId, ImportItemKind.uptime)).map(
      ({ document }) => document,
    );
    // The first of the 90 days that are over is 2 October. The day of the import is not over.
    const down = ranges.filter(({ majorSeconds }) => majorSeconds !== 0);
    expect(
      down.map(({ componentId, firstDay, lastDay, majorSeconds }) => ({
        ...{ componentId, firstDay, lastDay, majorSeconds },
      })),
    ).toEqual(
      [
        ['2026-10-02', 60],
        ['2026-11-15', 3_600],
        ['2026-12-30', 1],
      ].map(([day, majorSeconds]) => ({
        ...{ componentId: old.id, firstDay: day, lastDay: day, majorSeconds },
      })),
    );
    const dayCounts = components.map(({ id }) =>
      ranges
        .filter(({ componentId }) => componentId === id)
        .map(({ firstDay, lastDay }) => (Date.parse(lastDay) - Date.parse(firstDay)) / 86_400_000)
        .reduce((sum, moreDays) => sum + moreDays + 1, 0),
    );
    expect(dayCounts).toEqual([90, 11, 0, 0, 0]);
    const asked = world.statuspage.paths.filter((path) => path.includes('/uptime'));
    expect(asked.length).toBeLessThan(45);
  });

  it('takes only days that are over everywhere when it does not know the time zone', async () => {
    const account = readRecordedAccount();
    account.page.time_zone = 'A zone that nobody knows';
    await openWith(account);
    const readLastDays = async (): Promise<string[]> => {
      const { importId } = await world.read();
      const ranges = await world.listAll(importId, ImportItemKind.uptime);
      await world.staging.discard(importId);
      return [...new Set(ranges.map(({ document }) => document.lastDay))];
    };

    // 09:00 UTC on 31 December: twelve hours behind UTC, 30 December is not over.
    expect(await readLastDays()).toEqual(['2026-12-29']);
    world.access.clock.advance(3 * 60 * 60_000);
    expect(await readLastDays()).toEqual(['2026-12-30']);
  });

  it('goes on without what Statuspage does not give', async () => {
    const { account } = world.statuspage;
    const id = account.components.find(({ start_date }) => start_date === '2025-01-15')?.id ?? '';
    world.statuspage.answerFirst = (path): IStandInAnswer | null => {
      if (path.includes('/metrics?')) return { status: 403, body: { error: 'Not on this plan' } };
      if (path.includes(`/${id}/uptime`)) return { status: 422, body: { error: 'Hidden' } };
      return /\/incidents\/\w+$/.test(path) ? { status: 404, body: {} } : null;
    };

    const { importId, isComplete } = await world.read();

    expect(isComplete).toBe(true);
    const lists = await world.listAll(importId, ImportItemKind.list);
    const refused = lists.filter(({ document }) => document.isRefused);
    expect(refused.map(({ externalId }) => externalId)).toEqual([ImportItemKind.metric]);
    const ranges = await world.listAll(importId, ImportItemKind.uptime);
    const unknown = ranges.filter(({ document }) => document.majorSeconds === null);
    expect(unknown.map(({ document }) => document.componentId)).toEqual([id]);
    const open = await world.listAll(importId, ImportItemKind.openMaintenance);
    expect(open).toHaveLength(3);
    for (const { document, state } of open) {
      expect([document, state]).toEqual([null, ImportItemState.read]);
    }
  });

  it('says which of the page and the key is wrong', async () => {
    const { signal } = new AbortController();
    await expect(
      world.createReader().read({
        ...{ source: ImportSource.statuspage, pageId: 'zzzzzzzzzzzz' },
        ...{ apiKey: standInKey, signal },
      }),
    ).rejects.toMatchObject({ problem: SourceProblem.pageMissing });
    await expect(world.read(signal, 'anotherKey')).rejects.toMatchObject({
      problem: SourceProblem.keyRefused,
    });
  });

  it('lets one import run at a time', async () => {
    let second: Promise<unknown> | undefined;
    world.onRequest = (): void => {
      second ??= world.read().catch((error: unknown) => error);
    };

    expect((await world.read()).isComplete).toBe(true);
    expect(await second).toBeInstanceOf(ImportUnderWayException);
  });

  it('reads 1,100 components and years of incidents in an hour, a hundred rows at a time', async () => {
    const account = readRecordedAccount();
    const component = account.components.find(({ start_date }) => start_date === '2025-01-15');
    const incident = account.incidents.find(({ scheduled_for }) => scheduled_for === null);
    await openWith({
      ...account,
      components: repeat(component, 1_100, 'c'),
      incidents: repeat(incident, 3_000, 'i'),
    });
    const { clock, server } = world.access;
    const write = vi.spyOn(server.store.outsideWrites, 'write');
    const beganAtMs = clock.now().getTime();

    const { importId } = await world.read();

    expect(clock.now().getTime() - beganAtMs).toBeLessThan(60 * 60_000);
    // A page of components is written with a question about each and how far the list is.
    const largestWrite = Math.max(...write.mock.calls.map(([statements]) => statements.length));
    expect(largestWrite).toBe(201);
    expect(await world.listAll(importId, ImportItemKind.component)).toHaveLength(1_100);
    expect(await world.listAll(importId, ImportItemKind.incident)).toHaveLength(3_000);
    expect(await world.listAll(importId, ImportItemKind.uptime)).toHaveLength(1_100);
  });
});

describe('ImportReaderService: a list without an end (F50, task 1801)', () => {
  it('stops at a list that gives the same rows again and again, in whatever order, and loses nothing', async () => {
    await world.read();
    const wholeRows = await world.readRows();
    await openWith(readRecordedAccount());
    const { account, paths } = world.statuspage;
    let turn = 0;
    world.statuspage.answerFirst = (path): IStandInAnswer | null => {
      if (!path.includes('/incidents?')) return null;
      // So that the test ends without the rule too.
      if (paths.length > 40) return { status: 401, body: {} };
      turn += 1;
      const place = turn % account.incidents.length;
      const body = [...account.incidents.slice(place), ...account.incidents.slice(0, place)];
      return { status: 200, body };
    };

    // The second time it goes on with the page at which it stopped.
    for (const pageCount of [2, 3]) {
      await expect(world.read()).rejects.toMatchObject({ problem: SourceProblem.listEndless });
      expect(paths.filter((path) => path.includes('/incidents?'))).toHaveLength(pageCount);
    }

    world.statuspage.answerFirst = (): null => null;
    expect((await world.read()).isComplete).toBe(true);
    expect(await world.readRows()).toEqual(wholeRows);
  });

  it('stops at a list of more pages than any account has', async () => {
    const importId = await world.staging.open(
      world.statuspage.account.page.id,
      ImportSource.statuspage,
    );
    const progress = { nextPage: importRules.listPagesAtMost + 1, isRefused: false };
    await world.staging.save(importId, [
      {
        kind: ImportItemKind.list,
        externalId: ImportItemKind.component,
        state: ImportItemState.waiting,
        document: progress,
      },
    ]);

    await expect(world.read()).rejects.toMatchObject({ problem: SourceProblem.listEndless });
    expect(world.statuspage.paths.filter((path) => path.includes('/components?'))).toEqual([]);
  });
});
