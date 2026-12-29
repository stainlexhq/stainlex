import type { ComponentStatus } from '../enums/component-status.enum.js';

/** A component an event names (F50, design part 1 §4.3). */
export interface ISiteEventComponent {
  /** The component's id. It may have left the page since. */
  componentId: string;
  /** Its name, kept here because a component that left the page is in no other list. */
  name: string;
  /** The status the event claims for it while it is open. */
  status: ComponentStatus;
}
