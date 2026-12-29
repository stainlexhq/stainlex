import type { LeaseName } from '../enums/lease-name.enum.js';

/** A lease somebody holds, as `LeaseService.take` gives it (F50, design part 1 §1). */
export interface ILease {
  /** The job it is for. */
  readonly name: LeaseName;
  /** The holder's id: new each time a lease is taken, so two runs in one process are two holders. */
  readonly holder: string;
}
