import type { IStatusStore } from '@stainlex/status';
import type { IClock, IRandom } from '@stainlex/writer-kit';

import type { ImportChoiceService } from '../services/import-choice.service.js';
import type { ImportConsentService } from '../services/import-consent.service.js';
import type { ImportLeaseService } from '../services/import-lease.service.js';
import type { ImportStagingService } from '../services/import-staging.service.js';
import type { SubscriberArrivalService } from '../services/subscriber-arrival.service.js';
import type { SubscriberArrivalCounts } from './i-arriving-subscriber.js';
import type { IMissingDoubt } from './i-missing-people.js';

/** What becomes of the subscribers of a Statuspage account. */
export interface IImportedSubscribers {
  /** Of everybody whose address can be used. */
  counts: SubscriberArrivalCounts;
  /** Those of the new ones who have nothing left of what they chose. They hear of nothing until they choose anew. */
  choiceGoneCount: number;
  /** Those with an address that no email can reach. */
  unusableCount: number;
  /** Those who are here because an import brought them, and are taken out since they left Statuspage. */
  takenOutCount: number;
  /** Why nobody who is missing in the list is taken out; `null` when nothing speaks against it, or the service says who has left. */
  doubt: IMissingDoubt | null;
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
  /** Keeps imports apart. */
  importLease: ImportLeaseService;
  consents: ImportConsentService;
  /** The only source of now. */
  clock: IClock;
  /** For the id of the line in the change log. */
  random: IRandom;
}
