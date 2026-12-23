import type { DiagnosticCollector } from '@stainlex/diagnostics';

import type { TargetCheckOutcome } from '../enums/target-check-outcome.enum.js';

/**
 * What checking one written fixture SDK ended with (the Go and Python process specs, tasks 1351 and
 * 1350): the checks' outcome and the diagnostics they raised.
 */
export interface IFixtureCheck {
  /** How the checks ended. */
  outcome: TargetCheckOutcome;
  /** The diagnostics the checks raised. */
  collector: DiagnosticCollector;
}
