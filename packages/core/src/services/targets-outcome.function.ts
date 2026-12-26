import type { DomainException } from '@stainlex/diagnostics';

import type { IBuiltTarget } from '../interfaces/i-built-target.js';
import type { ITargetsOutcome } from '../interfaces/i-targets-outcome.js';

/**
 * Sorts the built targets into those written, those that failed, and those that did both.
 *
 * @param builtTargets - how each target's build ended, in registry order.
 * @param error - the deliberate failure that stopped the stage, or `null`.
 * @returns how the write-targets stage ended.
 */
export function toTargetsOutcome(
  builtTargets: readonly IBuiltTarget[],
  error: DomainException | null,
): ITargetsOutcome {
  const failed = builtTargets.filter(({ isFailed }) => isFailed);
  const writtenFailedTargets = failed.flatMap(({ writtenTarget }) => writtenTarget ?? []);
  return {
    writtenTargets: builtTargets
      .filter(({ isFailed }) => !isFailed)
      .flatMap(({ writtenTarget }) => writtenTarget ?? []),
    failedTargets: failed.map(({ target }) => target),
    ...(writtenFailedTargets.length === 0 ? {} : { writtenFailedTargets }),
    error,
  };
}
