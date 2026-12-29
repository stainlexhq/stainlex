import type { ISiteStatusChange } from './i-site-status-change.js';

/** One entry of `incidentUpdate.componentsJson` (F50, appendix §A). */
export interface IStoredStatusChange extends Pick<ISiteStatusChange, 'oldStatus' | 'newStatus'> {
  /** The component's id. */
  id: string;
}
