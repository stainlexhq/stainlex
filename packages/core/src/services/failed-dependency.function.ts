import { targetDependencies } from '@stainlex/config';
import { type DiagnosticCollector, DiagnosticSeverity } from '@stainlex/diagnostics';

/**
 * Reports that a target is not built because the build of one it is built on failed (F30, M10 task 835): the Go
 * SDK that failed its checks was not written, so the CLI has nothing to be checked against. A refusal of the
 * dependency is `reportBlockedDependency`'s, before anything is written.
 *
 * @param target - the target about to be built.
 * @param failedTargets - the targets that failed so far; a dependency is built before its dependents.
 * @param collector - receives the Error; it already holds the dependency's own.
 * @returns whether a dependency failed, and so the target too.
 */
export function reportFailedDependency(
  target: string,
  failedTargets: readonly string[],
  collector: DiagnosticCollector,
): boolean {
  const dependency = targetDependencies
    .get(target)
    ?.find((candidate) => failedTargets.includes(candidate));
  if (dependency === undefined) {
    return false;
  }
  collector.add({
    code: 'Build/DependencyFailed',
    severity: DiagnosticSeverity.error,
    message: `The ${target} target is not built, because the ${dependency} target it is built on failed its checks.`,
    location: { spec: null, config: null, surface: null },
    target,
    fix: `Fix the errors of the ${dependency} target; the ${target} target is then built too.`,
  });
  return true;
}
