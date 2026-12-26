import { DomainException } from '@stainlex/diagnostics';

import { CheckEnvironmentUnavailableException } from '../exceptions/check-environment-unavailable.exception.js';
import { ToolchainNotFoundException } from '../exceptions/toolchain-not-found.exception.js';
import type { IUncheckedCause } from '../interfaces/i-unchecked-cause.js';

/**
 * Says why a check could not run, from what stopped it: a missing program, an environment that could not be had, or a
 * file system that refused a folder or a copy, such as a read-only home, a full disk or a cache another user owns (R93).
 *
 * @param error - what was thrown.
 * @returns the cause.
 * @throws the error itself when it is anything else, because that is a fault of stainlex.
 */
export function toUncheckedCause(error: unknown): IUncheckedCause {
  if (
    error instanceof CheckEnvironmentUnavailableException ||
    error instanceof ToolchainNotFoundException
  ) {
    return { code: error.diagnosticCode, reason: error.message };
  }
  if (error instanceof Error && !(error instanceof DomainException) && 'code' in error) {
    return {
      code: 'Toolchain/EnvironmentUnavailable',
      reason: `its folder in the stainlex cache could not be prepared: ${error.message}`,
    };
  }
  throw error;
}
