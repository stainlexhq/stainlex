import type { ChangeTargetKind } from '../enums/change-target-kind.enum.js';

/**
 * What a change is about (F50, design part 1 §4.2).
 *
 * @remarks
 * Two people "edit the same thing" when their targets are equal. So the target is the thing a person opens and edits as
 * one: the incident for a change to one of its updates, the page for its settings or the order of its components.
 */
export interface IChangeTarget {
  /** What kind of thing it is. */
  kind: ChangeTargetKind;
  /** Its id; for something new, the id it is about to get. */
  id: string;
  /**
   * Set it when the change makes this thing, and its id is made anew for each request. A repeat with another id is then
   * still the same change; without it, a repeat must name the same id.
   */
  isNew?: boolean;
}
