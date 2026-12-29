import type { IDoctorFinding } from './i-doctor-finding.js';

/** What is known of a store's key without a call. */
export interface IDoctorCredentials {
  /** What is wrong with it; empty when nothing is. */
  findings: IDoctorFinding[];
  /** Whether the store may open all the same. */
  isUsable: boolean;
}
