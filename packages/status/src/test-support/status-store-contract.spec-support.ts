import { describe } from 'vitest';

import { defineConflictTests } from './status-store-conflicts.spec-support.js';
import type { IStatusStoreDatabases } from './status-store-fixture.spec-support.js';
import { defineLeaseTests } from './status-store-leases.spec-support.js';
import { defineOutsideWriteTests } from './status-store-outside-writes.spec-support.js';
import { definePremiseTests } from './status-store-premises.spec-support.js';
import { defineRepeatTests } from './status-store-repeats.spec-support.js';
import { defineWholeBatchTests } from './status-store-whole-batches.spec-support.js';

/**
 * What the store must do on every database (F50, design part 1 §4.2 and §1): the same tests run on `node:sqlite` and on
 * D1.
 *
 * @param adapterName - the adapter under test, for the suite's title.
 * @param databases - opens the adapter's databases.
 */
export function describeStatusStoreContract(
  adapterName: string,
  databases: IStatusStoreDatabases,
): void {
  describe(`the status store keeps its rule on ${adapterName} (F50, task 1723)`, () => {
    defineRepeatTests(databases);
    defineConflictTests(databases);
    definePremiseTests(databases);
    defineWholeBatchTests(databases);
    defineOutsideWriteTests(databases);
    defineLeaseTests(databases);
  });
}
