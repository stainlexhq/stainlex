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

/**
 * Applies F2's tiers to a spec extension that is not honoured yet: a feature that owns a target has
 * its extension judged by whether that target is enabled at all (F23's Go, F29's Terraform), and by
 * whether this run builds it (`build --target`, R41).
 *
 * @param ownerTargets - the targets the extension's feature owns; none for a feature that owns none.
 * @param enabledTargets - the targets the config enables.
 * @param generatedTargets - the enabled targets that are shipped.
 * @param verdictTargets - the generated targets this run builds: all of them without `--target`.
 * @returns a Note when no owner target is enabled, a Warning when one is but has no writer, a Note
 *   when this run builds none, otherwise the tier the output effect sets.
 */
export function resolveOwnedExtensionTier(
  ownerTargets: readonly string[],
  enabledTargets: readonly string[],
  generatedTargets: readonly string[],
  verdictTargets: readonly string[],
): INotYetHonouredOutcome {
  if (ownerTargets.length === 0) {
    return resolveOutputEffectTier(verdictTargets);
  }
  const enabledOwnerTargets = ownerTargets.filter((target) => enabledTargets.includes(target));
  if (enabledOwnerTargets.length === 0) {
    return {
      severity: DiagnosticSeverity.note,
      reason: `the ${ownerTargets.join(' and ')} target is not enabled`,
    };
  }
  if (!enabledOwnerTargets.some((target) => generatedTargets.includes(target))) {
    return resolveNoWriterTier(enabledOwnerTargets);
  }
  const isBuilt = enabledOwnerTargets.some((target) => verdictTargets.includes(target));
  return resolveOutputEffectTier(isBuilt ? verdictTargets : []);
}

/**
 * Filters the targets a run generates: enabled, shipped and, under `build --target`, selected (R41).
 *
 * @param enabledTargets - the targets the config enables.
 * @param shippedTargets - the targets with a registered writer.
 * @param selectedTargets - the targets `--target` selected; every target when absent.
 * @returns the generated targets, in the enabled order.
 */
export function filterGeneratedTargets(
  enabledTargets: readonly string[],
  shippedTargets: readonly string[],
  selectedTargets: readonly string[] | undefined,
): readonly string[] {
  return enabledTargets.filter(
    (target) => shippedTargets.includes(target) && (selectedTargets?.includes(target) ?? true),
  );
}
