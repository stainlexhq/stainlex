import type { IAdminMessage } from './i-admin-message.js';

/** What follows from a planned time of downtime that has passed (F50, design part 2 §8.2). */
export interface IDueAct extends Omit<IAdminMessage, 'tone'> {
  /**
   * Who does it: `clock` when it happens by itself in a minute, `person` when nobody else will, and `heldEnd` when a person
   * has to choose because checks still fail.
   */
  by: 'clock' | 'person' | 'heldEnd';
}
