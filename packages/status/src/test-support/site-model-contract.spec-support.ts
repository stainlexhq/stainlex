import { describe } from 'vitest';

import type { IStatusDatabase } from '../ports/status-database.port.js';
import {
  defineEventTests,
  defineLinkedPageTests,
  definePageTests,
  defineUptimeTests,
} from './site-model-contents.spec-support.js';
import { buildDatabases } from './site-model-fixture.spec-support.js';
import {
  defineImportedDayTests,
  definePrivacyTests,
  defineSelectionTests,
} from './site-model-rows.spec-support.js';

/**
 * What the public model must be on every database (F50, design part 1 §5.3): the same tests run on `node:sqlite` and on
 * D1.
 *
 * @param adapterName - the adapter under test, for the suite's title.
 * @param openEmpty - opens a new database without a table; the spec closes and deletes it.
 */
export function describeSiteModelContract(
  adapterName: string,
  openEmpty: () => Promise<IStatusDatabase>,
): void {
  describe(`the public model on ${adapterName} (F50, task 1729)`, () => {
    const databases = buildDatabases(openEmpty);
    definePrivacyTests(databases);
    defineSelectionTests(databases);
    definePageTests(databases);
    defineUptimeTests(databases);
    defineImportedDayTests(databases);
    defineEventTests(databases);
    defineLinkedPageTests(databases);
  });
}
