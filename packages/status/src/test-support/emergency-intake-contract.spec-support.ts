import { describe } from 'vitest';

import { defineConflictTests } from './emergency-intake-conflicts.spec-support.js';
import { defineFitTests, defineTimeTests } from './emergency-intake-fits.spec-support.js';
import { defineLimitTests } from './emergency-intake-limits.spec-support.js';
import type { OpenDatabase } from './emergency-intake-requests.spec-support.js';
import { defineMoveTest, defineStandingTests } from './emergency-intake-standing.spec-support.js';
import { defineStopTests } from './emergency-intake-stops.spec-support.js';

/**
 * Defines the tests of taking changes in that were made without the admin (F50, task 1742).
 *
 * @param name - the database.
 * @param openDatabase - opens a new one without a table.
 */
export function describeEmergencyIntakeContract(name: string, openDatabase: OpenDatabase): void {
  describe(`taking in what was written without the admin, on ${name} (F50, task 1742)`, () => {
    defineStopTests(openDatabase);
    defineFitTests(openDatabase);
    defineTimeTests(openDatabase);
    defineConflictTests(openDatabase);
    defineLimitTests(openDatabase);
    defineMoveTest(openDatabase);
    defineStandingTests(openDatabase);
  });
}
