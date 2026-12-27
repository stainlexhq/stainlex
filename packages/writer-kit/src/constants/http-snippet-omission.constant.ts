import { DiagnosticSeverity } from '@stainlex/diagnostics';

import type { IHttpSnippetOutcome } from '../interfaces/i-http-snippet-outcome.js';
import type { ILocatedResourceMethod } from '../interfaces/i-located-resource-method.js';
import type { ITargetWarning } from '../interfaces/i-target-warning.js';
import { readmeBlockOmittedCode } from './readme-block-omitted-code.constant.js';

/**
 * Words why a method has no curl or PowerShell snippet (R-N).
 *
 * @param located - the method and the resources that reach it.
 * @param form - the snippet's form, `curl` or `PowerShell`.
 * @param cause - why, worded to follow `because`, with no name of the method.
 * @returns the finding.
 */
const toHttpSnippetOmission = (
  { method, resourcePath }: ILocatedResourceMethod,
  form: string,
  cause: string,
): ITargetWarning => ({
  code: readmeBlockOmittedCode,
  severity: DiagnosticSeverity.note,
  specPointer: method.specPointer,
  configKeyPath: null,
  description: `method ${[...resourcePath, method.name].join('.')}: the ${form} snippet is left out, because ${cause}`,
  cause,
});

/**
 * Leaves a method's curl or PowerShell snippet out.
 *
 * @param located - the method and the resources that reach it.
 * @param form - the snippet's form, `curl` or `PowerShell`.
 * @param cause - why (`toHttpSnippetOmission`).
 * @returns the outcome.
 */
export const omitHttpSnippet = (
  located: ILocatedResourceMethod,
  form: string,
  cause: string,
): IHttpSnippetOutcome => ({
  snippet: null,
  warnings: [toHttpSnippetOmission(located, form, cause)],
});
