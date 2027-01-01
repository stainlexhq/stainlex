import { describe } from 'vitest';

import type { IStatusStoreDatabases } from './status-store-fixture.spec-support.js';
import { defineTellingAudienceTests } from './status-telling-audience.spec-support.js';
import { defineTellingCorrectionTests } from './status-telling-corrections.spec-support.js';
import { defineTellingFlowTests } from './status-telling-flows.spec-support.js';
import { defineTellingReleaseTests } from './status-telling-release.spec-support.js';
import { defineTellingSequenceTests } from './status-telling-sequences.spec-support.js';
import { defineTellingStopTests } from './status-telling-stops.spec-support.js';

/**
 * Who is told what, and when, on every database (F50, design part 2 §10.2 and §10.3).
 *
 * @param adapterName - the adapter under test, for the suite's title.
 * @param databases - opens the adapter's databases.
 */
export function describeStatusTellingContract(
  adapterName: string,
  databases: IStatusStoreDatabases,
): void {
  describe(`people are told once on ${adapterName} (F50, task 1789)`, () => {
    defineTellingAudienceTests(databases);
    defineTellingCorrectionTests(databases);
    defineTellingReleaseTests(databases);
    defineTellingStopTests(databases);
    defineTellingSequenceTests(databases);
    defineTellingFlowTests(databases);
  });
}
