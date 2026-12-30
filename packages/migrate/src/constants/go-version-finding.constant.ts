import { stainlexConfigFileName } from '@stainlex/config';
import { DiagnosticSeverity } from '@stainlex/diagnostics';

import { importDiagnosticCodes } from './import-diagnostic-codes.constant.js';
import type { IImportFindingRequest } from '../interfaces/i-import-finding-request.js';

/**
 * The Note that a new Go SDK starts on version 2. It has a code of its own, so it is not folded into the
 * other guesses: the choice cannot be taken back once the SDK is published.
 */
export const goVersionFinding: IImportFindingRequest = {
  code: importDiagnosticCodes.goVersionSet,
  severity: DiagnosticSeverity.note,
  message:
    '`targets.go.options.enable_v2` is `true`: the Go SDK is written in version 2, the current one.',
  fix: `Keep it. Without the key in ${stainlexConfigFileName} the SDK is version 1, and a change after you publish breaks the code that uses it.`,
  reason: 'The two versions are not compatible (targets/go.md)',
};
