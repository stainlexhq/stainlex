import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';

import type { RecordingSnippetRenderer } from './recording-snippet-renderer.service.js';

/**
 * Describes the code samples a target's language has none of, one Note per cause, so none is missing from the
 * docs site, `sdk.json` or the OpenAPI samples without a word (P1, F36, R-N).
 *
 * @param target - the target.
 * @param renderer - the target's renderer, after SDKJSON was built with it.
 * @returns the findings, in the order the causes were met: each with how many methods it leaves out, and the
 *   methods in its detail.
 */
export function toOmittedSnippetDiagnostics(
  target: string,
  { methodCount, omissions }: Pick<RecordingSnippetRenderer, 'methodCount' | 'omissions'>,
): IDiagnostic[] {
  const causes = [...new Set(omissions.map(({ cause }) => cause))];
  return causes.map((cause) => {
    const methods = omissions.filter((omission) => omission.cause === cause);
    return {
      code: 'Docs/CodeSamplesNotWritten',
      severity: DiagnosticSeverity.note,
      message: `The ${target} target has no code sample for ${String(methods.length)} of ${String(methodCount)} methods, because ${cause}.`,
      location: { spec: null, config: null, surface: null },
      target,
      fix: null,
      detail: methods.map(({ method }) => method).join(', '),
    };
  });
}
