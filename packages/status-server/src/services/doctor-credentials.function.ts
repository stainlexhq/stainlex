import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';

import { doctorWords } from '../constants/doctor-words.constant.js';
import type { IDoctorCredentials } from '../interfaces/i-doctor-credentials.js';

/**
 * Says what is known of a store's key before a call is made.
 *
 * @param fault - what is wrong with the key; `null` when nothing is.
 * @returns the finding, and whether it makes sense to open the store all the same.
 */
export function toCredentialFindings(fault: IDiagnostic | null): IDoctorCredentials {
  if (fault === null) {
    return { findings: [], isUsable: true };
  }
  const { code, message, severity } = fault;
  const isUsable = severity !== DiagnosticSeverity.error;
  const { halfKey, onlyFromGoogle } = doctorWords.anyStore;
  const nextStep = isUsable ? onlyFromGoogle : halfKey;
  return { findings: [{ code, severity, problem: message, nextStep }], isUsable };
}
