import { ComponentStatus } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { IStatuspageComponent } from '../interfaces/i-statuspage-component.js';
import type { IStatuspageIncident } from '../interfaces/i-statuspage-incident.js';
import { ImportWorld } from '../test-support/import-world.spec-support.js';
import {
  type IStandInAccount,
  readRecordedAccount,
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

/** @returns the component of an account that has this id. */
function find({ components }: IStandInAccount, id: string): IStatuspageComponent {
  const component = components.find((one) => one.id === id);
  if (component === undefined) throw new Error(`The account has no ${id}.`);
  return component;
}

describe('ImportComponentService (F50, task 1803)', () => {
  it('keeps ids, order, dates and switches', async () => {
    const { components, groups, page } = world.statuspage.account;

    await world.bringOver();

    const present = await world.contents.components.list(page.id);
    expect(present.map(({ id }) => id)).toEqual([
      ...['component001', 'component003', 'component005', 'component006', 'component007'],
      // The group stands last, and its components in their own order.
      ...['component002', 'component004'],
    ]);
    for (const component of present) {
      const old = components.find(({ id }) => id === component.id);
      expect(component).toMatchObject({
        ...{ name: old?.name, description: old?.description, position: old?.position },
        ...{ groupId: old?.group_id, startDate: old?.start_date, archivedAt: null },
        ...{ createdAt: Date.parse(old?.created_at ?? '') },
        ...{ updatedAt: Date.parse(old?.updated_at ?? '') },
        ...{ isUptimeShown: old?.showcase, isShownOnlyWhenDegraded: old?.only_show_if_degraded },
        ...{ isAutomatic: false, isAutomaticTold: false },
      });
    }
    const [group] = groups;
    expect(await world.contents.componentGroups.list(page.id)).toEqual([
      {
        ...{ id: group?.id, name: group?.name, description: null, position: group?.position },
        createdAt: Date.parse(group?.created_at ?? ''),
        updatedAt: Date.parse(group?.updated_at ?? ''),
      },
    ]);
    expect(JSON.stringify(await world.readPublicModel())).not.toContain('automation');
  });

  it('brings over no note in a description that readers did not see', async () => {
    const account = readRecordedAccount();
    find(account, 'component001').description = 'Our API.<!-- ask Ada -->';
    for (const group of account.groups) group.description = '<!-- ask Bob -->Payments';
    await openWith(account);

    await world.bringOver();

    const { componentGroups, components } = world.contents;
    const [first] = await components.list(account.page.id);
    expect(first).toMatchObject({ id: 'component001', description: 'Our API.' });
    const groups = await componentGroups.list(account.page.id);
    expect(groups.map(({ description }) => description)).toEqual(['Payments']);
  });

  it('takes the status of a component for its own only while no open incident names it', async () => {
    const account = readRecordedAccount();
    const down = { status: 'major_outage' };
    const downIds = ['component001', 'component003', 'component004'];
    account.components = account.components.map((one) =>
      downIds.includes(one.id) ? { ...one, ...down } : one,
    );
    const findOpen = (state: string): IStatuspageIncident => {
      const open = account.incidents.find(({ status }) => status === state);
      if (open === undefined) throw new Error(`The account has nothing that is ${state}.`);
      return open;
    };
    account.incidents = [
      { ...findOpen('identified'), components: [find(account, 'component004')] },
      // Work is going on at both; one of them is down besides, which is not what a maintenance says.
      {
        ...findOpen('in_progress'),
        components: ['component002', 'component003'].map((id) => find(account, id)),
      },
    ];
    await openWith(account);

    await world.bringOver();

    const statuses = (await world.contents.components.list(account.page.id)).map(
      ({ id, ownStatus }) => [id, ownStatus],
    );
    expect(statuses).toContainEqual(['component001', ComponentStatus.majorOutage]);
    expect(statuses).toContainEqual(['component004', ComponentStatus.operational]);
    expect(statuses).toContainEqual(['component002', ComponentStatus.operational]);
    expect(statuses).toContainEqual(['component003', ComponentStatus.majorOutage]);
  });

  // Only a maintenance is "verifying", and it says nothing of an outage.
  it.each(['investigating', 'identified', 'monitoring'])(
    'leaves the status to an incident that is %s',
    async (status) => {
      const account = readRecordedAccount();
      const [open] = account.incidents;
      if (open === undefined) throw new Error('The account has no incident.');
      const named = { ...find(account, 'component004'), status: 'major_outage' };
      account.components = account.components.map((one) => (one.id === named.id ? named : one));
      account.incidents = [{ ...open, status, components: [named] }];
      await openWith(account);

      await world.bringOver();

      const present = await world.contents.components.list(account.page.id);
      expect(present.find(({ id }) => id === named.id)?.ownStatus).toBe(
        ComponentStatus.operational,
      );
    },
  );

  it('leaves out a description that no form here would take, and names it', async () => {
    const account = readRecordedAccount();
    const description = 'x'.repeat(1_001);
    account.components = account.components.map((one) =>
      one.id === 'component001' ? { ...one, description } : one,
    );
    account.groups = account.groups.map((one) => ({ ...one, description }));
    await openWith(account);
    const { importId } = await world.read();
    const { pageId } = await world.importer.pages.write(importId);

    const problems = await world.importer.components.write({ importId, pageId });

    expect(problems).toEqual(
      ['Payments', 'API (example)'].map((name) => ({
        name,
        text: 'Its description has 1,001 characters, and 1,000 is the most. Add a shorter one here.',
      })),
    );
    const present = await world.contents.components.list(pageId);
    expect(present.find(({ id }) => id === 'component001')?.description).toBeNull();
  });

  it('brings over more components than one batch holds, and the same again', async () => {
    const account = readRecordedAccount();
    const model = find(account, 'component001');
    account.components = Array.from({ length: 230 }, (_value, place) => ({
      ...model,
      ...{ id: `many${String(place).padStart(8, '0')}`, position: 230 - place },
    }));
    await openWith(account);

    const importId = await world.bringOver();
    const once = await world.contents.components.list(account.page.id);
    await world.importer.components.write({ importId, pageId: account.page.id });

    expect(once).toHaveLength(230);
    expect(once.map(({ position }) => position)).toEqual(once.map((_one, place) => place + 1));
    expect(await world.contents.components.list(account.page.id)).toEqual(once);
  });
});
