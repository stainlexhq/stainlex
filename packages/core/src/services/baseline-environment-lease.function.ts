import type { DiagnosticCollector } from '@stainlex/diagnostics';
import { BaselineCheckUnavailableException } from '@stainlex/surface';

import { CheckEnvironmentState } from '../enums/check-environment-state.enum.js';
import type { IBaselineEnvironmentLeaseRequest } from '../interfaces/i-baseline-environment-lease-request.js';
import type { ICheckEnvironmentLease } from '../interfaces/i-check-environment-lease.js';

/**
 * Takes the check environment a target's baseline check runs on, held until `release` (M18 task
 * 1352): the one the head build's checks use, the same cached environment, so pyright is the pinned
 * one and never the `PATH`'s.
 *
 * @param request - the target, its head SDK and whether the run is offline.
 * @param collector - receives the Error of an environment `--offline` finds cold; any other failure is
 *   the exception's reason alone, with no "written but not checked" Warning (a diff writes nothing).
 * @returns the lease: with no environment for a target that needs none.
 * @throws BaselineCheckUnavailableException when the target needs an environment that could not be
 *   had (uv or npm not found, or its install failed): the check proves nothing without it.
 */
export async function leaseBaselineCheckEnvironment(
  { parts, target, sdkPath, isOffline }: IBaselineEnvironmentLeaseRequest,
  collector: DiagnosticCollector,
): Promise<ICheckEnvironmentLease> {
  const writer = parts.writers.find((candidate) => candidate.target === target);
  if (writer === undefined) {
    return {
      state: CheckEnvironmentState.notNeeded,
      environment: null,
      uncheckedReason: null,
      release: () => Promise.resolve(),
    };
  }
  const lease = await parts.pythonCheckEnvironmentService.prepare(
    { writer, sdkPath, isOffline, isWarningSilenced: true },
    collector,
  );
  if (lease.state === CheckEnvironmentState.notChecked) {
    await lease.release();
    throw new BaselineCheckUnavailableException(
      'pyright',
      lease.uncheckedReason ?? 'no check environment',
    );
  }
  return lease;
}
