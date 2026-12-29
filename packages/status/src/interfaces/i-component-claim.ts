import type { ComponentStatus } from '../enums/component-status.enum.js';

/** What was claimed for one component, from when to when (F50, appendix §A, table `componentClaim`). */
export interface IComponentClaim {
  /** The component. */
  componentId: string;
  /** The status claimed. */
  status: ComponentStatus;
  /** Since when, in milliseconds since 1970. */
  startedAt: number;
  /** Until when; `null` while it is claimed. */
  endedAt: number | null;
}
