import type { IDowntimeTelling } from './i-downtime-steps.js';
import type { IDowntimeWindow } from './i-downtime-window.js';

/** What a maker sets on a planned downtime itself (F50, SP-52, SP-53, SP-55, SP-59, SP-61, SP-62). */
export interface IDowntimeFields extends IDowntimeWindow, IDowntimeTelling {
  /** Its title. */
  name: string;
  /** The components it is about. */
  componentIds: readonly string[];
  /** Whether it starts by itself at its planned start. */
  isStartAutomatic: boolean;
  /** Whether its components show "under maintenance" while it is going on. */
  isClaimingComponents: boolean;
  /** Whether it ends by itself at its planned end. */
  isEndAutomatic: boolean;
  /**
   * Whether its components are released when it is completed. If not, their own status is set to "under maintenance" by hand,
   * as in Statuspage, until a person sets it back.
   */
  isReleasingComponents: boolean;
}
