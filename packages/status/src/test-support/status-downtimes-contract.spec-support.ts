import { describe } from 'vitest';

import { defineDowntimeClaimTests } from './status-downtimes-claims.spec-support.js';
import { defineDowntimeCorrectionTests } from './status-downtimes-corrections.spec-support.js';
import { defineDowntimeMoveTests } from './status-downtimes-moves.spec-support.js';
import { defineDowntimeWindowTests } from './status-downtimes-window.spec-support.js';
import type { IStatusStoreDatabases } from './status-store-fixture.spec-support.js';

/**
 * What planned downtime must do on every database (F50, design part 2 §8). The random sequences of the components test the
 * same against a slow model.
 *
 * @param adapterName - the adapter under test, for the suite's title.
 * @param databases - opens the adapter's databases.
 */
export function describeStatusDowntimesContract(
  adapterName: string,
  databases: IStatusStoreDatabases,
): void {
  describe(`downtime moves by the table and gives up its own claims on ${adapterName} (F50, task 1726)`, () => {
    defineDowntimeMoveTests(databases);
    defineDowntimeClaimTests(databases);
    defineDowntimeWindowTests(databases);
    defineDowntimeCorrectionTests(databases);
  });
}
