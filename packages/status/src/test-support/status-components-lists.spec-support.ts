import { expect, it } from 'vitest';

import type { IStatusContentServices } from '../interfaces/i-status-content-services.js';
import {
  createComponents,
  describeRequest,
  openComponentServers,
  readComponent,
} from './status-components-fixture.spec-support.js';
import {
  type IStatusStoreDatabases,
  readEverything,
  readRevision,
  startMs,
} from './status-store-fixture.spec-support.js';

/** Reads the page's lists as names: `Group: A B` for a group, and the name for a component without one. */
async function readOutline({
  components,
  componentGroups,
}: IStatusContentServices): Promise<string[]> {
  const listed = await components.list('page');
  const groups = await componentGroups.list('page');
  const entries = [
    ...groups.map(({ id, name, position }) => {
      const members = listed.filter(({ groupId }) => groupId === id);
      return { position, text: [`${name}:`, ...members.map((member) => member.name)].join(' ') };
    }),
    ...listed
      .filter(({ groupId }) => groupId === null)
      .map(({ name, position }) => ({ position, text: name })),
  ];
  return entries.sort((a, b) => a.position - b.position).map(({ text }) => text);
}

/** The tests of a component's fields. */
function defineFieldTests(databases: IStatusStoreDatabases): void {
  it('makes a component once, with what its maker says and the rest as usual', async () => {
    const { firstContent, secondContent, firstClock } = await openComponentServers(databases);
    const fields = { name: 'API', description: 'Payments and refunds' };

    const record = await firstContent.components.create(describeRequest('c1'), fields);
    const repeat = await secondContent.components.create(describeRequest('c1'), fields);
    firstClock.nowMs += 1000;
    const changed = await firstContent.components.change(describeRequest('c2'), record.target.id, {
      description: null,
      name: undefined,
      isUptimeShown: false,
    });

    expect(repeat).toEqual(record);
    expect(changed.replacedTexts).toEqual([
      { name: 'description', text: 'Payments and refunds' },
      { name: 'isUptimeShown', text: 'true' },
    ]);
    expect(await firstContent.components.list('page')).toEqual([
      {
        ...{ id: record.target.id, groupId: null, name: 'API', description: null, position: 0 },
        ...{ startDate: null, ownStatus: 'operational', shownStatus: 'operational' },
        ...{ isUptimeShown: false, isShownOnlyWhenDegraded: false, isAutomatic: false },
        isAutomaticTold: false,
        ...{ createdAt: startMs, updatedAt: startMs + 1000, archivedAt: null },
      },
    ]);
  });

  it('refuses what has no name or names something that is not there, and writes nothing', async () => {
    const { first, firstContent } = await openComponentServers(databases);
    const { components, componentGroups, componentOrder } = firstContent;
    const [api = ''] = await createComponents(firstContent, 'API');
    const before = await readEverything(first);
    const request = describeRequest('c1');

    const missingNames = [
      components.create(request, { name: ' ' }),
      components.change(request, api, { name: '' }),
      componentGroups.create(request, { name: '' }),
    ];
    const missingThings = [
      components.create(request, { name: 'Web', groupId: 'absent' }),
      components.change(request, 'absent', { name: 'Web' }),
      componentGroups.create(request, { name: 'EU', componentIds: ['absent'] }),
      componentGroups.change(request, 'absent', { name: 'EU' }),
      componentGroups.delete(request, 'absent'),
    ];

    for (const { reason } of await rejections(missingNames)) {
      expect(reason).toMatchObject({ code: 'Status/ChangeRefused', refusal: 'nameMissing' });
    }
    for (const { reason } of await rejections(missingThings)) {
      expect(reason).toMatchObject({ code: 'Status/TargetMissing' });
    }
    await expect(componentOrder.order(request, null, ['absent'])).rejects.toMatchObject({
      refusal: 'orderOutdated',
    });
    expect(await readEverything(first)).toEqual(before);
  });
}

/** Waits for promises that must all reject. */
async function rejections(
  attempts: ReadonlyArray<Promise<unknown>>,
): Promise<PromiseRejectedResult[]> {
  const results = await Promise.allSettled(attempts);
  const rejected = results.filter((result) => result.status === 'rejected');
  expect(rejected).toHaveLength(attempts.length);
  return rejected;
}

/** The tests of groups. */
function defineGroupTests(databases: IStatusStoreDatabases): void {
  it('moves components between groups and to the page, last in each', async () => {
    const { firstContent } = await openComponentServers(databases);
    const { components, componentGroups } = firstContent;
    const [a = '', b = '', c = '', d = ''] = await createComponents(
      firstContent,
      ...['A', 'B', 'C', 'D'],
    );
    const { target: eu } = await componentGroups.create(describeRequest('eu'), {
      name: 'EU',
      componentIds: [c, a],
    });
    const { target: us } = await componentGroups.create(describeRequest('us'), { name: 'US' });
    expect(await readOutline(firstContent)).toEqual(['B', 'D', 'EU: C A', 'US:']);

    await components.change(describeRequest('m1'), c, { groupId: us.id });
    await components.change(describeRequest('m2'), b, { groupId: eu.id });
    expect(await readOutline(firstContent)).toEqual(['D', 'EU: A B', 'US: C']);
    await components.change(describeRequest('m3'), a, { groupId: null, name: 'A2' });
    expect(await readOutline(firstContent)).toEqual(['D', 'EU: B', 'US: C', 'A2']);

    const record = await componentGroups.change(describeRequest('m4'), eu.id, {
      description: 'Frankfurt',
      componentIds: [d, c],
    });
    expect(record.replacedTexts).toEqual([
      { name: 'description', text: '' },
      { name: 'componentIds', text: b },
    ]);
    expect(await readOutline(firstContent)).toEqual(['EU: D C', 'US:', 'A2', 'B']);
    expect(await componentGroups.list('page')).toMatchObject([
      { id: eu.id, description: 'Frankfurt' },
      { id: us.id, description: null },
    ]);
  });

  it('keeps the components of a deleted group, archived ones included', async () => {
    const { firstContent } = await openComponentServers(databases);
    const [a = '', b = '', c = ''] = await createComponents(firstContent, 'A', 'B', 'C');
    const { target } = await firstContent.componentGroups.create(describeRequest('g'), {
      name: 'EU',
      componentIds: [c, b, a],
    });
    await firstContent.components.archive(describeRequest('archive'), b);

    const record = await firstContent.componentGroups.delete(describeRequest('delete'), target.id);

    expect(record.replacedTexts).toEqual([
      { name: 'name', text: 'EU' },
      { name: 'description', text: '' },
      { name: 'componentIds', text: `${c} ${a}` },
    ]);
    expect(await readOutline(firstContent)).toEqual(['C', 'A']);
    expect(await readComponent(firstContent, b)).toMatchObject({ groupId: null, name: 'B' });
  });
}

/** The test of a group's times. */
function defineGroupTimeTests(databases: IStatusStoreDatabases): void {
  it('says when a group was made and last changed', async () => {
    const { firstContent, firstClock } = await openComponentServers(databases);
    const { componentGroups } = firstContent;
    const { target } = await componentGroups.create(describeRequest('g'), { name: 'EU' });
    expect(await componentGroups.list('page')).toMatchObject([
      { createdAt: startMs, updatedAt: startMs },
    ]);

    firstClock.nowMs += 1000;
    await componentGroups.change(describeRequest('c'), target.id, { name: 'Europe' });

    expect(await componentGroups.list('page')).toMatchObject([
      { name: 'Europe', createdAt: startMs, updatedAt: startMs + 1000 },
    ]);
  });
}

/** The tests of the order. */
function defineOrderTests(databases: IStatusStoreDatabases): void {
  it('orders a group, and the page with its groups', async () => {
    const { firstContent } = await openComponentServers(databases);
    const [a = '', b = '', c = '', d = ''] = await createComponents(
      firstContent,
      ...['A', 'B', 'C', 'D'],
    );
    const { target } = await firstContent.componentGroups.create(describeRequest('g'), {
      name: 'EU',
      componentIds: [a, b],
    });

    const record = await firstContent.componentOrder.order(describeRequest('o1'), null, [
      ...[target.id, d, c],
    ]);
    await firstContent.componentOrder.order(describeRequest('o2'), target.id, [b, a]);

    expect(record).toMatchObject({
      target: { kind: 'page', id: 'page' },
      replacedTexts: [{ name: 'order', text: `${c} ${d} ${target.id}` }],
    });
    expect(await readOutline(firstContent)).toEqual(['EU: B A', 'D', 'C']);
    const names = (await firstContent.components.list('page')).map(({ name }) => name);
    expect(names).toEqual(['B', 'A', 'D', 'C']);
  });

  it('puts a component somebody added in the meantime after the ordered ones', async () => {
    const { first, firstContent, secondContent } = await openComponentServers(databases);
    const [a = '', b = ''] = await createComponents(firstContent, 'A', 'B');
    const seenRevision = await readRevision(first);
    await createComponents(secondContent, 'C');

    await firstContent.componentOrder.order(describeRequest('o1', seenRevision), null, [b, a]);

    expect(await readOutline(firstContent)).toEqual(['B', 'A', 'C']);
    await expect(
      secondContent.componentOrder.order(describeRequest('o2', seenRevision), null, [a, b]),
    ).rejects.toMatchObject({ code: 'Status/EditedMeanwhile' });
  });

  it('holds 1,100 components', async () => {
    const { firstContent } = await openComponentServers(databases);
    const names = Array.from({ length: 1100 }, (_, number) => `Part ${String(number)}`);
    await createComponents(firstContent, ...names.slice(0, 20));
    const { target } = await firstContent.componentGroups.create(describeRequest('g'), {
      name: 'All',
    });
    await createComponents(firstContent, ...names.slice(20));
    const ids = (await firstContent.components.list('page')).map(({ id }) => id);

    await firstContent.componentGroups.change(describeRequest('all'), target.id, {
      componentIds: ids.toReversed(),
    });

    const listed = await firstContent.components.list('page');
    expect(listed.map(({ name }) => name)).toEqual(names.toReversed());
  });
}

/**
 * The tests of the components' fields, groups and order (F50, SP-8 to SP-13).
 *
 * @param databases - opens the adapter's databases.
 */
export function defineComponentListTests(databases: IStatusStoreDatabases): void {
  defineFieldTests(databases);
  defineGroupTests(databases);
  defineGroupTimeTests(databases);
  defineOrderTests(databases);
}
