import type { DiagnosticSeverity } from '@stainlex/diagnostics';

/** What to say of one thing that is wrong. */
export interface IDoctorAdvice {
  /** What is wrong, in plain words. It holds no secret. */
  problem: string;
  /** The one thing a person does about it. */
  nextStep: string;
}

/** One thing that `status doctor` found (F50, design part 3 §16.1). */
export interface IDoctorFinding extends IDoctorAdvice {
  /** Its `Status/*` code; `null` where the catalogue has none, as for a full disk or a check that could not be made. */
  code: string | null;
  /** How bad it is. Only an Error makes the command fail. */
  severity: DiagnosticSeverity;
}
