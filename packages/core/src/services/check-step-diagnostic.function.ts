import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';
import {
  goCacheMissPattern,
  goToolchainMissPattern,
  type ITargetCheckCommand,
  TargetCheckStep,
  ToolchainKind,
} from '@stainlex/writer-kit';

import type { ICheckCommandOutcome } from '../interfaces/i-check-command-outcome.js';
import type { ICheckCommandRequest } from '../interfaces/i-check-command-request.js';

/**
 * The diagnostic code of each step's failure: Stainless's Misc codes, which carry no prefix (F35).
 * A `Record` over the enum, so adding a step without a code does not compile.
 */
const failureCodeByStep: Record<TargetCheckStep, string> = {
  [TargetCheckStep.lint]: 'LinterCommandError',
  [TargetCheckStep.test]: 'TestCommandError',
};

/**
 * Says why a target's check step failed: the SDK's own fault, or, in an offline run, a Go module or toolchain that
 * is not in the module cache, which is no fault of the SDK (M11 lane C, finding C-1).
 *
 * @param request - the target and the step.
 * @param checkCommand - the command that failed.
 * @param outcome - how it ended, with its output's excerpt.
 * @param isOffline - whether the run may not use the network.
 * @returns the step's own Misc code, or `Toolchain/EnvironmentUnavailable`, as a cold Python environment is; both
 *   Errors.
 */
export function toCheckStepDiagnostic(
  { target, step, earlierDependencies = [] }: ICheckCommandRequest,
  checkCommand: Omit<ITargetCheckCommand, 'step'>,
  outcome: ICheckCommandOutcome,
  isOffline: boolean,
): IDiagnostic {
  const isGoCacheCold =
    isOffline &&
    checkCommand.toolchain === ToolchainKind.go &&
    (goCacheMissPattern.test(outcome.outputExcerpt) ||
      goToolchainMissPattern.test(outcome.outputExcerpt));
  const summary = isGoCacheCold
    ? `The ${target} SDK was not checked: this run is offline, and the Go module cache lacks a module or toolchain the SDK needs. Run the same command once without --offline, or run \`go mod download\` in the SDK, then try again.`
    : `The ${target} ${toStepName(step, checkCommand)} failed (${outcome.summary}): ${checkCommand.command}`;
  return {
    code: isGoCacheCold ? 'Toolchain/EnvironmentUnavailable' : failureCodeByStep[step],
    severity: DiagnosticSeverity.error,
    message: `${summary}
${outcome.outputExcerpt}`,
    location: { spec: null, config: null, surface: null },
    target,
    fix: isGoCacheCold ? null : toBuildTogetherFix(target, earlierDependencies),
  };
}

/**
 * Says to build a target with the ones it is built on, whose earlier output may be older than it.
 *
 * @param target - the target whose check failed.
 * @param dependencies - the targets it is built on that this run did not build.
 * @returns the fix, or `null` when this run built them all.
 */
function toBuildTogetherFix(target: string, dependencies: readonly string[]): string | null {
  if (dependencies.length === 0) {
    return null;
  }
  const targetFlags = [...dependencies, target].map((name) => `--target ${name}`).join(' ');
  return `The ${target} target was checked against the ${dependencies.join(' and ')} target of an earlier run, which may not fit it. Build both: ${targetFlags}.`;
}

/** Names the step in the message, with the package it checks when that is not the SDK itself. */
function toStepName(
  step: TargetCheckStep,
  { workspace }: Pick<ITargetCheckCommand, 'workspace'>,
): string {
  return workspace === undefined ? `${step} step` : `${workspace.subject} ${step} step`;
}
