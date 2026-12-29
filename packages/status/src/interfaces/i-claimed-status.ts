import type { ComponentStatus } from '../enums/component-status.enum.js';

/** What an incident says about one component (F50, SP-32). */
export interface IClaimedStatus {
  /** The component's id. */
  id: string;
  /** The status the incident claims for it while it is open. */
  status: ComponentStatus;
}
