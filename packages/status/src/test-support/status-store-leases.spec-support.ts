import { expect, it } from 'vitest';

import { leaseTimes } from '../constants/lease-times.constant.js';
import { LeaseName } from '../enums/lease-name.enum.js';
import { type IStatusStoreDatabases, openTwoServers } from './status-store-fixture.spec-support.js';

/**
 * The tests of the leases (F50, design part 1 §1).
 *
 * @param databases - opens the adapter's databases.
 */
export function defineLeaseTests(databases: IStatusStoreDatabases): void {
  it('lets one of two holders take a lease', async () => {
    const { first, second } = await openTwoServers(databases);

    const leases = await Promise.all([
      first.leases.take(LeaseName.publish),
      second.leases.take(LeaseName.publish),
      first.leases.take(LeaseName.publish),
    ]);

    expect(leases.filter((lease) => lease !== null)).toHaveLength(1);
    expect(await second.leases.take(LeaseName.mail)).not.toBeNull();
  });

  it('frees a lease that is given up, and one whose holder died', async () => {
    const { first, second, secondClock } = await openTwoServers(databases);
    const givenUp = await first.leases.take(LeaseName.publish);
    if (givenUp === null) throw new Error('the lease was not free');
    await first.leases.giveUp(givenUp);
    expect(await second.leases.take(LeaseName.publish)).not.toBeNull();

    await first.leases.take(LeaseName.time);
    secondClock.nowMs += leaseTimes.durationMs - 1;
    expect(await second.leases.take(LeaseName.time)).toBeNull();
    secondClock.nowMs += 1;
    expect(await second.leases.take(LeaseName.time)).not.toBeNull();
  });

  it('keeps a lease that is renewed, and tells a holder that lost it', async () => {
    const { first, second, firstClock, secondClock } = await openTwoServers(databases);
    const lease = await first.leases.take(LeaseName.publish);
    if (lease === null) throw new Error('the lease was not free');
    firstClock.nowMs += leaseTimes.durationMs - 1;
    expect(await first.leases.renew(lease)).toBe(true);
    secondClock.nowMs += leaseTimes.durationMs;
    expect(await second.leases.take(LeaseName.publish)).toBeNull();

    secondClock.nowMs += leaseTimes.durationMs;
    expect(await second.leases.take(LeaseName.publish)).not.toBeNull();

    firstClock.nowMs = secondClock.nowMs;
    expect(await first.leases.renew(lease)).toBe(false);
    await first.leases.giveUp(lease);
    expect(await first.leases.take(LeaseName.publish)).toBeNull();
  });

  it('does not believe a lease that a wrong clock ends far in the future', async () => {
    const { first, second, firstClock } = await openTwoServers(databases);
    firstClock.nowMs += leaseTimes.durationMs - 1;
    await first.leases.take(LeaseName.publish);
    expect(await second.leases.take(LeaseName.publish)).toBeNull();

    firstClock.nowMs = Date.UTC(2099, 0, 1);
    await first.leases.take(LeaseName.mail);
    expect(await second.leases.take(LeaseName.mail)).not.toBeNull();
  });
}
