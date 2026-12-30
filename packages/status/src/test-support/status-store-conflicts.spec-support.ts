import { expect, it } from 'vitest';

import { ChangeActorKind } from '../enums/change-actor-kind.enum.js';
import { ChangeTargetKind } from '../enums/change-target-kind.enum.js';
import { createStatusStore } from '../status-store.module.js';
import {
  appendToName,
  describeChange,
  interruptBeforeBatch,
  type IStatusStoreDatabases,
  openTwoServers,
  readEverything,
  readIncidentName,
  readRevision,
  seededRevision,
} from './status-store-fixture.spec-support.js';

/** The tests of writes that are tried again. */
function defineRetryTests(databases: IStatusStoreDatabases): void {
  it('retries by itself when something else changed', async () => {
    const { first, second } = await openTwoServers(databases);
    const other = describeChange('c1', {
      target: { kind: ChangeTargetKind.incident, id: 'slowness' },
    });
    await second.contentWrites.write(appendToName(other));

    const record = await first.contentWrites.write(
      appendToName(describeChange('c2'), seededRevision),
    );

    expect(record.revision).toBe(seededRevision + 2);
    expect(await readIncidentName(first, 'slowness')).toBe('[c1]');
    expect(await readIncidentName(first, 'outage')).toBe('[c2]');
  });

  it('plans again from the new state when a write came between its reading and its batch', async () => {
    const { database, second, firstClock } = await openTwoServers(databases);
    const interruptions = [describeChange('c1')];
    const store = createStatusStore(
      interruptBeforeBatch(database, async () => {
        for (const change of interruptions.splice(0)) {
          await second.contentWrites.write(appendToName(change));
        }
      }),
      { clock: firstClock, random: { nextFloat: () => 0 } },
    );

    const record = await store.contentWrites.write(appendToName(describeChange('c2')));

    expect(await readIncidentName(second, 'outage')).toBe('[c1][c2]');
    expect(record.replacedTexts).toEqual([{ name: 'name', text: '[c1]' }]);
  });

  it('loses no write of two servers that race', async () => {
    const { first, second } = await openTwoServers(databases);
    const ids = Array.from({ length: 20 }, (_, number) => `c${String(number)}`);

    for (let at = 0; at < ids.length; at += 2) {
      await Promise.all(
        [first, second].map((store, server) =>
          store.contentWrites.write(appendToName(describeChange(ids[at + server] ?? ''))),
        ),
      );
    }

    const name = await readIncidentName(first, 'outage');
    expect(name.match(/c\d+/g)?.toSorted()).toEqual(ids.toSorted());
    expect(await readRevision(first)).toBe(seededRevision + ids.length);
  });
}

/** The tests of writes a person must look at again. */
function defineAskingTests(databases: IStatusStoreDatabases): void {
  it('asks the person when the same incident changed, and keeps both texts', async () => {
    const { first, second } = await openTwoServers(databases);
    const theirs = await second.contentWrites.write(
      appendToName(
        describeChange('c1', {
          actor: { kind: ChangeActorKind.member, id: 'ben' },
          writtenTexts: [{ name: 'body', text: 'We found the cause.' }],
        }),
      ),
    );
    const before = await readEverything(first);
    const own = describeChange('c2', { writtenTexts: [{ name: 'body', text: 'Still looking.' }] });

    const failure: unknown = await first.contentWrites
      .write(appendToName(own, seededRevision))
      .catch((error: unknown) => error);

    expect(failure).toMatchObject({
      code: 'Status/EditedMeanwhile',
      exitCode: 1,
      ownTexts: own.writtenTexts,
      changesMeanwhile: [theirs],
    });
    expect(String(failure)).not.toMatch(/the cause|Still looking/);
    expect(await readEverything(first)).toEqual(before);

    // Having seen both, the person sends the same change again.
    await first.contentWrites.write(appendToName(own, theirs.revision));
    expect(await readIncidentName(first, 'outage')).toBe('[c1][c2]');
  });

  it('asks the person when the same incident changes between reading and writing', async () => {
    const { database, second, firstClock } = await openTwoServers(databases);
    const store = createStatusStore(
      interruptBeforeBatch(database, () =>
        second.contentWrites.write(appendToName(describeChange('c1'))),
      ),
      { clock: firstClock, random: { nextFloat: () => 0 } },
    );

    await expect(
      store.contentWrites.write(appendToName(describeChange('c2'), seededRevision)),
    ).rejects.toMatchObject({
      code: 'Status/EditedMeanwhile',
      changesMeanwhile: [{ id: 'c1' }],
    });
    expect(await readIncidentName(second, 'outage')).toBe('[c1]');
  });

  it('asks a person whose form is ahead of the page, as after a restore', async () => {
    const { first } = await openTwoServers(databases);

    await expect(
      first.contentWrites.write(appendToName(describeChange('c1'), seededRevision + 5)),
    ).rejects.toMatchObject({
      code: 'Status/EditedMeanwhile',
      changesMeanwhile: [],
      isPageBusy: false,
    });
  });
}

/** The test of a page that never holds still. */
function defineGivingUpTests(databases: IStatusStoreDatabases): void {
  it('gives up after three retries, with the text kept and nothing written', async () => {
    const { database, second, firstClock } = await openTwoServers(databases);
    const attempts: number[] = [];
    const store = createStatusStore(
      interruptBeforeBatch(database, () => {
        attempts.push(attempts.length);
        const target = { kind: ChangeTargetKind.incident, id: 'slowness' };
        const change = describeChange(`other${String(attempts.length)}`, { target });
        return second.contentWrites.write(appendToName(change));
      }),
      { clock: firstClock, random: { nextFloat: () => 0 } },
    );
    const own = describeChange('c1');

    await expect(store.contentWrites.write(appendToName(own))).rejects.toMatchObject({
      code: 'Status/EditedMeanwhile',
      ownTexts: own.writtenTexts,
      changesMeanwhile: [],
      isPageBusy: true,
      message: expect.stringContaining('Send your change again') as string,
    });

    expect(attempts).toHaveLength(4);
    expect(await readIncidentName(second, 'outage')).toBe('');
    expect(await readRevision(second)).toBe(seededRevision + 4);
    expect(JSON.stringify([...(await readEverything(second))])).not.toContain('"c1"');
  });
}

/**
 * The tests of writes that meet other writes (F50, design part 1 §4.2).
 *
 * @param databases - opens the adapter's databases.
 */
export function defineConflictTests(databases: IStatusStoreDatabases): void {
  defineRetryTests(databases);
  defineAskingTests(databases);
  defineGivingUpTests(databases);
}
