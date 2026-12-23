import { DiagnosticSeverity } from '@stainlex/diagnostics';

import type { INotYetHonouredOutcome } from '../interfaces/i-not-yet-honoured-outcome.js';

/**
 * Applies F2's tier for a key whose owner targets have no writer: the target is skipped, so the key
 * is a Warning.
 *
 * @param ownerTargets - the targets that own the key, none of them shipped.
 * @returns the Warning outcome naming them.
 */
export function resolveNoWriterTier(ownerTargets: readonly string[]): INotYetHonouredOutcome {
  return {
    severity: DiagnosticSeverity.warning,
    reason: `the ${ownerTargets.join(' and ')} target has no writer yet, so it is skipped`,
  };
}

/**
 * Applies F2's tier for a key that would change generated output (P2): an Error when a target is
 * generated, else a Note.
 *
 * @param generatedTargets - the generated targets the key could change.
 * @returns the Error outcome naming them, or a Note when there are none.
 */
export function resolveOutputEffectTier(
  generatedTargets: readonly string[],
): INotYetHonouredOutcome {
  if (generatedTargets.length > 0) {
    return {
      severity: DiagnosticSeverity.error,
      reason: `it would change the ${generatedTargets.join(' and ')} output, which must match Stainless`,
    };
  }
  return { severity: DiagnosticSeverity.note, reason: 'no target being generated depends on it' };
}
