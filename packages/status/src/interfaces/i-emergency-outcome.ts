import type { DomainException } from '@stainlex/diagnostics';

import type { EmergencyFile } from './i-emergency-file.js';
import type { IPublishOutcome } from './i-publish-outcome.js';
import type { ISiteModel } from './i-site-model.js';

/** What a page made without the admin leaves out (F50, design part 1 §5.4). */
export interface IEmergencyPublication extends IPublishOutcome {
  /** The files in `emergency/` that are not on the page: they cannot be read, or do not fit. They wait for a person. */
  waitingFileIds: readonly string[];
  /** The page with every change that fits; `null` when somebody published during every read of it. */
  page: ISiteModel | null;
}

/** What came of a change that was written without the admin (F50, design part 1 §5.4). */
export interface IEmergencyOutcome {
  /** The file, which is in the store: the change cannot be lost any more, and must not be made a second time. */
  file: EmergencyFile;
  /** Where readers see it: the page of the incident or, for a component, the front page. */
  publicAddress: string;
  /** How the page was published; `null` when it was not. */
  publication: IEmergencyPublication | null;
  /**
   * Why it was not; `null` when it was: the store failed, or a newer stainlex published just now. Whoever publishes next, here
   * or in the admin, shows the change.
   */
  failure: DomainException | null;
}

/** What a change would do, found out without one write to the store (F50, design part 1 §5.4, "Rehearsal"). */
export interface IEmergencyRehearsal extends Pick<IEmergencyOutcome, 'file' | 'publicAddress'> {
  /** The keys that would be written, in their order. */
  keys: readonly string[];
  /** As in `IEmergencyPublication`. */
  waitingFileIds: readonly string[];
  /** The page as it would be. */
  page: ISiteModel;
}
