import { expect, it } from 'vitest';

import { ChangeActorKind } from '../enums/change-actor-kind.enum.js';
import { ChangeTargetKind } from '../enums/change-target-kind.enum.js';
import type { IContentWrite } from '../interfaces/i-content-write.js';
import type { IContentWritePlan } from '../interfaces/i-content-write-plan.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import { ChangeLogService } from '../services/change-log.service.js';
import {
  appendToName,
  describeChange,
  insertPage,
  type IStatusStoreDatabases,
  openTwoServers,
  readIncidentName,
  readRevision,
  seededRevision,
} from './status-store-fixture.spec-support.js';

/** A number of sign-ups. */
interface ICountRow {
  count: number;
}

/**
 * Lets something happen once inside a plan, after it has read and before it returns.
 *
 * @param contentWrite - the write.
 * @param happen - what to do; it may throw, as a plan does that read a state in between.
 * @returns the write with the longer plan.
 */
function interruptPlanOnce(
  contentWrite: IContentWrite,
  happen: () => Promise<unknown>,
): IContentWrite {
  const interruptions = [happen];
  return {
    ...contentWrite,
    plan: async (context): Promise<IContentWritePlan> => {
      const plan = await contentWrite.plan(context);
      await interruptions.pop()?.();
      return plan;
    },
  };
}

/** @returns a write that says in its incident's name how many sign-ups it read, and holds itself to that number. */
function countInName(id: string): IContentWrite {
  const change = describeChange(id);
  return {
    change,
    seenRevision: null,
    plan: async ({ reader }): Promise<IContentWritePlan> => {
      const [row] = await reader.readAll<ICountRow>({
        sql: "SELECT COALESCE(SUM(count), 0) AS count FROM rateCount WHERE bucket = 'signUp'",
        values: [],
      });
      const count = row?.count ?? 0;
      return {
        statements: [
          {
            sql: 'UPDATE incident SET name = ?2 WHERE id = ?1',
            values: [change.target.id, String(count)],
          },
        ],
        replacedTexts: [],
        conditions: [
          {
            sql: '(SELECT COALESCE(SUM(count), 0) FROM rateCount WHERE bucket = ?1) = ?2',
            values: ['signUp', count],
          },
        ],
      };
    },
  };
}

/** The tests of what a plan read and what then changed. */
function definePlanPremiseTests(databases: IStatusStoreDatabases): void {
  it('plans again when a write came after the plan had read and before it returned', async () => {
    const { first, second } = await openTwoServers(databases);

    await first.contentWrites.write(
      interruptPlanOnce(appendToName(describeChange('c2')), () =>
        second.contentWrites.write(appendToName(describeChange('c1'))),
      ),
    );

    // Were the revision read after the plan, the guard would hold and c1 would be gone.
    expect(await readIncidentName(first, 'outage')).toBe('[c1][c2]');
  });

  it('plans again when a plan refused a state that has moved on', async () => {
    const { first, second } = await openTwoServers(databases);

    const record = await first.contentWrites.write(
      interruptPlanOnce(appendToName(describeChange('c2')), async () => {
        await second.contentWrites.write(appendToName(describeChange('c1')));
        throw new Error('refused on an old state');
      }),
    );

    expect(record.revision).toBe(seededRevision + 2);
  });

  it('plans again when a condition outside the page content no longer holds', async () => {
    const { first, second } = await openTwoServers(databases);
    const signUp: IStatusStatement = {
      sql: "INSERT INTO rateCount (bucket, windowStart, count) VALUES ('signUp', 0, 1)",
      values: [],
    };

    const record = await first.contentWrites.write(
      interruptPlanOnce(countInName('c1'), () => second.outsideWrites.write([signUp])),
    );

    expect(await readIncidentName(first, 'outage')).toBe('1');
    expect(record.revision).toBe(seededRevision + 1);
  });
}

/** The tests of many writers. */
function defineQueueTests(databases: IStatusStoreDatabases): void {
  it('refuses none of twenty writers at once on one server, and keeps their order', async () => {
    const { first } = await openTwoServers(databases);
    const ids = Array.from({ length: 20 }, (_, number) => `c${String(number)}`);

    await Promise.all(ids.map((id) => first.contentWrites.write(appendToName(describeChange(id)))));

    expect(await readIncidentName(first, 'outage')).toBe(ids.map((id) => `[${id}]`).join(''));
    expect(await readRevision(first)).toBe(seededRevision + ids.length);
  });

  it('goes on with the queue after a write that is refused', async () => {
    const { first } = await openTwoServers(databases);
    const refused = first.contentWrites.write({
      ...appendToName(describeChange('c1')),
      plan: () => Promise.reject(new Error('not allowed')),
    });
    const next = first.contentWrites.write(appendToName(describeChange('c2')));

    await expect(refused).rejects.toThrow('not allowed');
    expect((await next).revision).toBe(seededRevision + 1);
  });
}

/** The test of what counts as a change to the same thing. */
function defineChangesSinceTests(databases: IStatusStoreDatabases): void {
  it('lists the later changes to the same thing on the same page, oldest first', async () => {
    const { first, firstClock } = await openTwoServers(databases);
    const write = async (contentWrite: IContentWrite): Promise<void> => {
      // Each later change has an earlier time, as when a clock is set back: the order is the revisions'.
      firstClock.nowMs -= 1_000;
      await first.contentWrites.write(contentWrite);
    };
    const outage = describeChange('seen');
    await write(appendToName(outage));
    await write(appendToName(describeChange('later1')));
    const { kind } = outage.target;
    await write(appendToName(describeChange('otherThing', { target: { kind, id: 'slowness' } })));
    const sameIdOtherKind = { kind: ChangeTargetKind.component, id: outage.target.id };
    await write(appendToName(describeChange('otherKind', { target: sameIdOtherKind })));
    await write(
      appendToName(describeChange('later2', { actor: { kind: ChangeActorKind.token, id: 'key' } })),
    );
    await write({
      change: describeChange('makeOther', { pageId: 'other' }),
      seenRevision: null,
      plan: () => Promise.resolve({ statements: [insertPage('other')], replacedTexts: [] }),
    });
    for (const id of ['other1', 'other2', 'other3']) {
      await write(appendToName(describeChange(id, { pageId: 'other' })));
    }

    const changes = await new ChangeLogService(first.reader).readChangesSince(
      outage,
      seededRevision + 1,
    );

    expect(changes.map(({ id }) => id)).toEqual(['later1', 'later2']);
  });
}

/**
 * The tests of what a content write relies on (F50, design part 1 §4.2).
 *
 * @param databases - opens the adapter's databases.
 */
export function definePremiseTests(databases: IStatusStoreDatabases): void {
  definePlanPremiseTests(databases);
  defineQueueTests(databases);
  defineChangesSinceTests(databases);
}
