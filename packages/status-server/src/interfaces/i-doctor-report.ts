import type { IDoctorFinding } from './i-doctor-finding.js';

/** How one check of `status doctor` ended. */
export interface IDoctorResult {
  /** What was checked, in plain words. */
  name: string;
  /** What is wrong; empty when all is well. */
  findings: readonly IDoctorFinding[];
}

/** What `status doctor` says (F50, design part 3 §16.1). */
export interface IDoctorReport {
  /** Every check, always in the same order. */
  checks: readonly IDoctorResult[];
  /** Whether there is an Error among the findings. */
  isFailing: boolean;
}
