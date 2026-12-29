import { describe } from 'vitest';

import { defineClockSequenceTests } from './status-clock-sequences.spec-support.js';
import { defineClockStepTests } from './status-clock-steps.spec-support.js';
import type { IStatusStoreDatabases } from './status-store-fixture.spec-support.js';

/**
 * What the clock must do on every database (F50, design part 2 §8.2).
 *
 * @param adapterName - the adapter under test, for the suite's title.
 * @param databases - opens the adapter's databases.
 */
export function describeStatusClockContract(
  adapterName: string,
  databases: IStatusStoreDatabases,
): void {
  describe(`the clock starts and ends downtime on ${adapterName} (F50, task 1754)`, () => {
    defineClockStepTests(databases);
    defineClockSequenceTests(databases);
  });
}
