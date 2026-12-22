import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';

import type { ILoadedCheck } from '../interfaces/i-loaded-check.js';

/** The code raised for a check that holds an `unconverted` step (M17 appendix §E). */
const stepUnconvertedCode = 'Monitor/StepUnconverted';

/**
 * The one `Monitor/StepUnconverted` Warning of a check whose steps hold importer markers (M17 design 2 §8.6), raised
 * once per check per run, whatever the attempts: each marker step is `skipped` and never sent, and the check's status
 * is decided by its other steps.
 *
 * @param check - the loaded check, its `use` steps expanded, so a marker in a used check counts too.
 * @returns one Warning naming each marker step with its source pointer and reason; empty when the check has none.
 */
export function describeUnconvertedSteps(check: ILoadedCheck): IDiagnostic[] {
  const markers = check.steps.flatMap(({ index, config }) =>
    config.unconverted === undefined
      ? []
      : [
          `step ${index} (${config.unconverted.sourcePath}): ${config.unconverted.reason.replace(/\.$/, '')}`,
        ],
  );
  if (markers.length === 0) {
    return [];
  }
  return [
    {
      code: stepUnconvertedCode,
      severity: DiagnosticSeverity.warning,
      message: `The check "${check.file.name}" has ${markers.length} unconverted step(s), skipped: ${markers.join('; ')}. Rebuild each by hand, then delete its unconverted step.`,
      location: { spec: null, config: null, surface: null },
      target: null,
      fix: null,
    },
  ];
}
