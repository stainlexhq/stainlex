import { describe } from 'vitest';

import { defineAutomaticTests } from './status-automatic.spec-support.js';
import { defineDraftSequenceTests } from './status-drafts-sequences.spec-support.js';
import { defineDraftStepTests } from './status-drafts-steps.spec-support.js';
import type { IStatusStoreDatabases } from './status-store-fixture.spec-support.js';

/**
 * What becomes of the monitor's drafts on every database (F50, design part 2 §6.4 and §6.5).
 *
 * @param adapterName - the adapter under test, for the suite's title.
 * @param databases - opens the adapter's databases.
 */
export function describeStatusDraftsContract(
  adapterName: string,
  databases: IStatusStoreDatabases,
): void {
  describe(`the monitor's drafts on ${adapterName} (F50, task 1764)`, () => {
    defineDraftStepTests(databases);
    defineDraftSequenceTests(databases);
  });
  describe(`what is on automatic on ${adapterName} (F50, task 1765)`, () => {
    defineAutomaticTests(databases);
  });
}
