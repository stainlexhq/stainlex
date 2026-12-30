import type { ComponentStatus } from '../enums/component-status.enum.js';

/** What an update changed about one component (F50, appendix §A, `incidentUpdate.componentsJson`). */
export interface ISiteStatusChange {
  /** The component's id. */
  componentId: string;
  /** Its name. */
  name: string;
  /** The status before. */
  oldStatus: ComponentStatus;
  /** The status after. */
  newStatus: ComponentStatus;
}
