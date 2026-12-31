import type { IStatusStore } from '@stainlex/status';
import type { IClock, IRandom } from '@stainlex/writer-kit';

import type { ImportChoiceService } from '../services/import-choice.service.js';
import type { ImportConsentService } from '../services/import-consent.service.js';
import type { ImportStagingService } from '../services/import-staging.service.js';
import type { SubscriberArrivalService } from '../services/subscriber-arrival.service.js';
import type { SubscriberArrivalCounts } from './i-arriving-subscriber.js';

/** What becomes of the subscribers of a Statuspage account. */
export interface IImportedSubscribers {
  /** Of everybody whose address can be used. */
  counts: SubscriberArrivalCounts;
  /** Those with an address that no email can reach. */
  unusableCount: number;
  /**
   * Those who get email from now on, and may have been added without being asked: whom the question of the preview is about. Whoever
   * is here already is not among them.
   */
  oldCount: number;
}

/** What brings the subscribers of a Statuspage account over. */
export interface IImportSubscriberParts {
  store: Pick<IStatusStore, 'reader' | 'outsideWrites'>;
  staging: Pick<ImportStagingService, 'find' | 'list'>;
  /** Knows what was answered about people who may never have been asked. */
  choices: Pick<ImportChoiceService, 'find'>;
  arrivals: SubscriberArrivalService;
  consents: ImportConsentService;
  /** The only source of now. */
  clock: IClock;
  /** For the id of the line in the change log. */
  random: IRandom;
}
