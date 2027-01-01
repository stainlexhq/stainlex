import { createStatusModule, type IStatusDatabase, type IStatusStatement } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { DeliveryWorld } from '../test-support/delivery-world.spec-support.js';
import { DeliveryLeaseService } from './delivery-lease.service.js';

/** One step of a query plan. */
interface IPlanRow {
  detail: string;
}

let world: DeliveryWorld;

/** @returns the service on a connection; the world's own when left out. */
function createLeases(
  database: IStatusDatabase = world.access.server.database,
): DeliveryLeaseService {
  const store = createStatusModule(world.access.parts).createStore(database);
  return new DeliveryLeaseService(store, world.access.clock, world.signUpDay);
}

beforeEach(async () => {
  world = await DeliveryWorld.open(1);
  await world.addUpdate('first');
  await world.release();
});

afterEach(async () => {
  await world.close();
});

describe('DeliveryLeaseService (F50, task 1790)', () => {
  it('gives a message to one of two who have read it, also once a claim has run out', async () => {
    const [first, second] = [createLeases(), createLeases()];
    for (let round = 0; round < 2; round += 1) {
      const [due] = await first.listDue('page', 0);
      const [same] = await second.listDue('page', 0);
      if (due === undefined || same === undefined) throw new Error('Nothing is due.');
      expect(await second.claim(same)).not.toBeNull();
      expect(await first.claim(due)).toBeNull();
      expect(await first.listDue('page', 0)).toEqual([]);
      world.passLease();
    }
  });

  it('believes no claim that a wrong clock has made for years', async () => {
    const inTenYears = String(world.access.clock.now().getTime() + 10 * 365 * 86_400_000);
    await world.run(`UPDATE delivery SET state = 'sending', leaseUntil = ${inTenYears}`);
    const [due] = await createLeases().listDue('page', 0);
    if (due === undefined) throw new Error('Nothing is due.');
    expect(await createLeases().claim(due)).not.toBeNull();
  });

  it('leaves a kind that has no text yet where it is', async () => {
    await world.run("UPDATE notice SET kind = 'postmortem'");
    expect(await createLeases().hasWork('page', 0)).toBe(false);
    expect(await world.readStates()).toEqual(['first to p1: waiting']);
  });

  it('goes through no table from end to end', async () => {
    const { database } = world.access.server;
    const statements: IStatusStatement[] = [];
    const leases = createLeases({
      readAll: (statement) => (statements.push(statement), database.readAll(statement)),
      writeBatch: (batch) => (statements.push(...batch), database.writeBatch(batch)),
      backUp: () => database.backUp(),
    });
    await leases.hasWork('page', 0);
    const [due] = await leases.listDue('page', 0);
    if (due === undefined) throw new Error('Nothing is due.');
    await leases.claim(due);

    expect(statements).toHaveLength(3);
    const steps: string[] = [];
    for (const { sql, values } of statements) {
      const plan = await database.readAll<IPlanRow>({ sql: `EXPLAIN QUERY PLAN ${sql}`, values });
      steps.push(...plan.map(({ detail }) => detail));
    }
    // It may go through the few rows it has just picked, and the components of a notice.
    const scans = steps.filter((step) => /^SCAN (?!CONSTANT|\(subquery|json_each)/.test(step));
    expect(scans).toEqual([]);
    // Of a long queue it reads the first rows only: those that are due, in their order.
    const dueStep = 'deliveryDue (noticeId=? AND newerNoticeId=? AND dueAt<?)';
    expect(steps.filter((step) => step.includes(dueStep)).length).toBeGreaterThanOrEqual(2);
  });
});
