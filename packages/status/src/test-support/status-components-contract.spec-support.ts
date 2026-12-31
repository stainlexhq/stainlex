import { describe } from 'vitest';

import { defineComponentClaimTests } from './status-components-claims.spec-support.js';
import {
  defineComponentAgainTests,
  defineComponentDayImportTests,
  defineComponentImportLimitTests,
  defineComponentImportTests,
} from './status-components-import.spec-support.js';
import { defineComponentListTests } from './status-components-lists.spec-support.js';
import { defineComponentSequenceTests } from './status-components-sequences.spec-support.js';
import { defineStartDateTests } from './status-components-start-dates.spec-support.js';
import type { IStatusStoreDatabases } from './status-store-fixture.spec-support.js';

/**
 * What the components must do on every database (F50, design part 1 §4.3): their statuses are kept by SQL, so the same
 * tests run on `node:sqlite` and on D1.
 *
 * @param adapterName - the adapter under test, for the suite's title.
 * @param databases - opens the adapter's databases.
 */
export function describeStatusComponentsContract(
  adapterName: string,
  databases: IStatusStoreDatabases,
): void {
  describe(`the components show the worst claimed status on ${adapterName} (F50, task 1724)`, () => {
    defineComponentClaimTests(databases);
    defineComponentSequenceTests(databases);
    defineStartDateTests(databases);
    defineComponentListTests(databases);
    defineComponentImportTests(databases);
    defineComponentImportLimitTests(databases);
    defineComponentAgainTests(databases);
    defineComponentDayImportTests(databases);
  });
}
