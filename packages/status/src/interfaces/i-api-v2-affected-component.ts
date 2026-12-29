import type { ComponentStatus } from '../enums/component-status.enum.js';

/** What an update changed about one component, with Statuspage's keys (F50, raw 15 §9.2). */
export interface IApiV2AffectedComponent {
  /** The component's id. */
  code: string;
  /** Its name, after that of its group. */
  name: string;
  /** The status before. */
  old_status: ComponentStatus;
  /** The status after. */
  new_status: ComponentStatus;
}
