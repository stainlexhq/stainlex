import { expect, it } from 'vitest';

import { ChangeActorKind } from '../enums/change-actor-kind.enum.js';
import { ChangeTargetKind } from '../enums/change-target-kind.enum.js';
import type { IContentWrite } from '../interfaces/i-content-write.js';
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
  startMs,
} from './status-store-fixture.spec-support.js';

/** The tests of a request that is sent again. */
function defineSentAgainTests(databases: IStatusStoreDatabases): void {
  it('gives the first result when the same change id comes twice', async () => {
    const { first, second, secondClock } = await openTwoServers(databases);
    const change = describeChange('c1');
    const firstRecord = await first.contentWrites.write(appendToName(change, seededRevision));
    const before = await readEverything(first);
    secondClock.nowMs += 60_000;

    // The repeat still says it saw the revision before the first one, which by itself would look like a conflict.
    const secondRecord = await second.contentWrites.write(appendToName(change, seededRevision));

    expect(secondRecord).toEqual(firstRecord);
    expect(firstRecord).toEqual({
      ...change,
      atMs: startMs,
      revision: seededRevision + 1,
      replacedTexts: [{ name: 'name', text: '' }],
    });
    expect(await readEverything(first)).toEqual(before);
  });

  it('gives both of two racing requests with one change id the same result', async () => {
    const { first, second, secondClock } = await openTwoServers(databases);
    secondClock.nowMs += 5;
    const contentWrite = appendToName(describeChange('c1'), seededRevision);

    const [firstRecord, secondRecord] = await Promise.all([
      first.contentWrites.write(contentWrite),
      second.contentWrites.write(contentWrite),
    ]);

    expect(secondRecord).toEqual(firstRecord);
    expect(await readIncidentName(first, 'outage')).toBe('[c1]');
    expect(await readRevision(first)).toBe(seededRevision + 1);
  });

  it('gives a repeat the first result though its plan would now refuse', async () => {
    const { first, second } = await openTwoServers(databases);
    const contentWrite = appendToName(describeChange('c1'));
    const firstRecord = await first.contentWrites.write(contentWrite);
    const refused: IContentWrite = {
      ...contentWrite,
      plan: () => Promise.reject(new Error('already done')),
    };

    expect(await second.contentWrites.write(refused)).toEqual(firstRecord);
  });
}

/** The tests of answers that are lost and ids that are used twice. */
function defineDoubtfulIdTests(databases: IStatusStoreDatabases): void {
  it('gives the result when the batch was committed and its answer was lost', async () => {
    const { database, first } = await openTwoServers(databases);
    const store = createStatusStore(
      {
        ...interruptBeforeBatch(database, () => Promise.resolve()),
        writeBatch: async (statements) => {
          await database.writeBatch(statements);
          throw new Error('connection lost');
        },
      },
      { clock: { now: () => new Date(startMs) }, random: { nextFloat: () => 0 } },
    );

    const record = await store.contentWrites.write(appendToName(describeChange('c1')));

    expect(record.revision).toBe(seededRevision + 1);
    expect(await readIncidentName(first, 'outage')).toBe('[c1]');
  });

  it.each([
    ['another maker', { actor: { kind: ChangeActorKind.token, id: 'key' } }],
    ['another action', { action: 'delete' }],
    ['another kind of target', { target: { kind: ChangeTargetKind.component, id: 'outage' } }],
  ])('refuses a change id that belongs to a change of %s', async (_, parts) => {
    const { first } = await openTwoServers(databases);
    await first.contentWrites.write(appendToName(describeChange('c1')));
    const before = await readEverything(first);

    await expect(
      first.contentWrites.write(appendToName(describeChange('c1', parts))),
    ).rejects.toMatchObject({ code: 'Status/ChangeIdReused', exitCode: 1 });

    expect(await readEverything(first)).toEqual(before);
  });
}

/**
 * The tests of a change id that comes twice (F50, design part 1 §4.2).
 *
 * @param databases - opens the adapter's databases.
 */
export function defineRepeatTests(databases: IStatusStoreDatabases): void {
  defineSentAgainTests(databases);
  defineDoubtfulIdTests(databases);
}
