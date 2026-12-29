import type { IDoctorFinding } from './i-doctor-finding.js';
import type { IDoctorPageFile } from './i-doctor-page-file.js';

/** Where the front page was found at the public address. */
export interface IDoctorFrontPage {
  /** The page as it came; `null` when it is at neither place. */
  file: IDoctorPageFile | null;
  /** What is wrong with the place; empty when `/` opens it. */
  findings: IDoctorFinding[];
}
