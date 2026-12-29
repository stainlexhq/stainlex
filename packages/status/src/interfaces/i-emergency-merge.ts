import type { DomainException } from '@stainlex/diagnostics';

import type { IEmergencyView } from './i-emergency-view.js';
import type { ISiteModel } from './i-site-model.js';

/** What a merge works from (F50, design part 1 §5.4): the published model, and every file that can be read. */
export interface IEmergencyMergeSource extends IEmergencyView {
  /** The ids of all files in `emergency/`, those that cannot be read included. The model names no other. */
  storedIds: readonly string[];
  /** The present moment, which ends the last of the 90 days. */
  nowMs: number;
}

/** The page with the files it lacked (F50, design part 1 §5.4). */
export interface IEmergencyMerge {
  /** The model. It still has the serial number of the published one. */
  model: ISiteModel;
  /** Whether it is another page than the published one, but for the time that has passed. */
  isChanged: boolean;
  /**
   * Why files did not fit as they are, by their ids. The text of one that has a text and an incident is on the page all the
   * same, and the model holds that file. Any other waits in the store for a person.
   */
  refusals: ReadonlyMap<string, DomainException>;
}
