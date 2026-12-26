import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';

import type { SnippetOmissionLog } from './snippet-omission-log.service.js';

/**
 * Describes the code samples a language has none of, one Note per cause, so none is missing from the docs
 * site, `sdk.json` or the OpenAPI samples without a word (P1, F36, R-N).
 *
 * @param label - the language as the message names it: the target, `curl` or `PowerShell`.
 * @param target - the target, or `null` for the HTTP samples, which belong to none.
 * @param log - what was left out while SDKJSON was built.
 * @returns the findings, in the order the causes were met: each with how many methods it leaves out, and the
 *   methods in its detail.
 */
export function toOmittedSnippetDiagnostics(
  label: string,
  target: string | null,
  { methodCount, omissions }: SnippetOmissionLog,
): IDiagnostic[] {
  const causes = [...new Set(omissions.map(({ cause }) => cause))];
  return causes.map((cause) => {
    const methods = omissions.filter((omission) => omission.cause === cause);
    return {
      code: 'Docs/CodeSamplesNotWritten',
      severity: DiagnosticSeverity.note,
      message: `${String(methods.length)} of ${String(methodCount)} methods have no ${label} code sample, because ${cause}.`,
      location: { spec: null, config: null, surface: null },
      target,
      fix: null,
      detail: methods.map(({ method }) => method).join(', '),
    };
  });
}
