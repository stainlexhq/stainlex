import type { DiagnosticCollector } from '@stainlex/diagnostics';

import type { TargetCheckOutcome } from '../enums/target-check-outcome.enum.js';

/**
 * What checking one written Go fixture SDK ended with (task 1351's process spec): the checks' outcome
 * and the diagnostics they raised.
 */
export interface IGoFixtureCheck {
  /** How the checks ended. */
  outcome: TargetCheckOutcome;
  /** The diagnostics the checks raised. */
  collector: DiagnosticCollector;
}
