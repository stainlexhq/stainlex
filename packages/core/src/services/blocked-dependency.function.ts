import { targetDependencies } from '@stainlex/config';
import { type DiagnosticCollector, DiagnosticSeverity } from '@stainlex/diagnostics';

import type { IBuildSources } from '../interfaces/i-build-sources.js';

/**
 * Reports that a target is not built because one it is built on is not (F20, F30; M10 task 812): the CLI
 * wraps the Go SDK, so no CLI is written for a Go SDK that was refused. The Error names the first reason
 * the dependency was refused for, which is the one to fix.
 *
 * @param target - the target about to be inspected.
 * @param blockedTargets - the targets blocked so far; a dependency is inspected before its dependents.
 * @param sources - the config that locates the finding, at `targets.<target>`.
 * @param collector - holds the dependency's own findings, and receives this one.
 * @returns whether a dependency is blocked, and so the target too.
 */
export function reportBlockedDependency(
  target: string,
  blockedTargets: readonly string[],
  sources: IBuildSources,
  collector: DiagnosticCollector,
): boolean {
  const dependency = targetDependencies
    .get(target)
    ?.find((candidate) => blockedTargets.includes(candidate));
  if (dependency === undefined) {
    return false;
  }
  const refusal = collector
    .list()
    .find(
      (diagnostic) =>
        diagnostic.target === dependency && diagnostic.severity === DiagnosticSeverity.error,
    );
  const reason = refusal === undefined ? '' : ` ${refusal.code}: ${refusal.message}`;
  collector.add({
    code: 'Unsupported/NotYetWritten',
    severity: DiagnosticSeverity.error,
    message: `The ${target} target is not built, because the ${dependency} target it is built on is not.${reason}`,
    location: {
      spec: null,
      config: sources.modelSource.configDocument.positions.positionOf(`targets.${target}`),
      surface: null,
    },
    target,
    fix: `Fix what stops the ${dependency} target, or set \`skip: true\` on targets.${target}.`,
  });
  return true;
}
