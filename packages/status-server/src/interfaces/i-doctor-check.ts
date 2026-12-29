import type { IDoctorFinding } from './i-doctor-finding.js';

/** One check of `status doctor` (F50, design part 3 §16.1). */
export interface IDoctorCheck {
  /** What is checked, in plain words. */
  name: string;
  /**
   * What it means that the check fails itself or takes too long. The problem is then the reason.
   */
  failure: Pick<IDoctorFinding, 'code' | 'severity' | 'nextStep'>;
  /**
   * Makes the check. It may reject, and it may hang: the doctor stops waiting for it.
   *
   * @returns what is wrong, each with its own next step; nothing when all is well.
   */
  run: () => Promise<readonly IDoctorFinding[]>;
}

/** Some checks that belong together. A new one joins the list in `doctor.module.ts`. */
export interface IDoctorPart {
  /** @returns the checks that this page's `status.yml` calls for, in the order they are shown. */
  listChecks: () => readonly IDoctorCheck[];
}
