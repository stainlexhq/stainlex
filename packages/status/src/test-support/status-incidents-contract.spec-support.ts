import { describe } from 'vitest';

import { defineEventImportTests } from './status-events-import.spec-support.js';
import { defineIncidentDraftTests } from './status-incidents-drafts.spec-support.js';
import { defineIncidentGuardTests } from './status-incidents-guards.spec-support.js';
import { defineIncidentListTests } from './status-incidents-lists.spec-support.js';
import { defineIncidentMoveTests } from './status-incidents-moves.spec-support.js';
import { defineIncidentPastTests } from './status-incidents-past.spec-support.js';
import { defineIncidentRecordTests } from './status-incidents-records.spec-support.js';
import { defineIncidentUptimeTests } from './status-incidents-uptime.spec-support.js';
import { defineQueryPlanTests } from './status-query-plans.spec-support.js';
import type { IStatusStoreDatabases } from './status-store-fixture.spec-support.js';

/**
 * What the incidents must do on every database (F50, design part 2 §7): what follows from their past is worked out by SQL,
 * so the same tests run on `node:sqlite` and on D1.
 *
 * @param adapterName - the adapter under test, for the suite's title.
 * @param databases - opens the adapter's databases.
 */
export function describeStatusIncidentsContract(
  adapterName: string,
  databases: IStatusStoreDatabases,
): void {
  describe(`incidents move by the table and count from their start on ${adapterName} (F50, task 1725)`, () => {
    defineIncidentMoveTests(databases);
    defineIncidentDraftTests(databases);
    defineIncidentRecordTests(databases);
    defineIncidentPastTests(databases);
    defineIncidentUptimeTests(databases);
    defineIncidentGuardTests(databases);
    defineQueryPlanTests(databases);
    defineIncidentListTests(databases);
    defineEventImportTests(databases);
  });
}
