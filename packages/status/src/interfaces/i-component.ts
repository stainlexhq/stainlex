import type { ComponentStatus } from '../enums/component-status.enum.js';
import type { IComponentFields } from './i-component-fields.js';

/** One part of the service on the page (F50, appendix §A, table `component`). */
export interface IComponent extends IComponentFields {
  /** Its id: 12 characters, or up to 40 when it was imported. */
  id: string;
  /** What the page shows: the worst status claimed for it (F50, design part 1 §4.3). */
  shownStatus: ComponentStatus;
  /** Its place among the components of its group; without a group, among the groups and the other components without one. */
  position: number;
  /** When it was made, in milliseconds since 1970. */
  createdAt: number;
  /** When its own fields were last changed. An incident or a new order does not count. */
  updatedAt: number;
  /** When it was taken off the page; `null` while it is on it. */
  archivedAt: number | null;
}
