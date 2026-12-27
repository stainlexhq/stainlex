import type { IChildProcessOutcome } from '@stainlex/writer-kit';

import {
  checkEnvironmentInstallFailedReason,
  checkEnvironmentOutputLimitChars,
} from '../constants/python-check-environment.constant.js';
import { CheckEnvironmentUnavailableException } from '../exceptions/check-environment-unavailable.exception.js';
import type { ICheckWorkspaceParts } from '../interfaces/i-check-workspace-parts.js';
import type { IInstallStep } from '../interfaces/i-install-step.js';

/**
 * Runs one install command, and turns its failure into the check environment's.
 *
 * @param parts - the process runner and how long the command may run.
 * @param step - the command.
 * @returns how it ended, when it exited `0`.
 * @throws CheckEnvironmentUnavailableException when it did not.
 * @remarks
 * It runs with stainlex's own environment, so the installer's own variables (an index, a mirror, `UV_OFFLINE`) reach it.
 */
export async function runInstallStep(
  { processRunner, timeoutMs }: Pick<ICheckWorkspaceParts, 'processRunner' | 'timeoutMs'>,
  { label, command, args, cwd }: IInstallStep,
): Promise<IChildProcessOutcome> {
  const outcome = await processRunner.run({
    command,
    args,
    cwd,
    environment: {},
    timeoutMs,
    outputLimitChars: checkEnvironmentOutputLimitChars,
    isEnvironmentIsolated: false,
  });
  if (outcome.exitCode === 0 && !outcome.timedOut) {
    return outcome;
  }
  const ending =
    outcome.spawnError ??
    (outcome.timedOut ? 'timed out' : `exited with code ${String(outcome.exitCode)}`);
  throw new CheckEnvironmentUnavailableException(
    `${checkEnvironmentInstallFailedReason}: ${label} ${ending}\n${outcome.output.replace(/\r\n?/gu, '\n').trim()}`,
    false,
  );
}
