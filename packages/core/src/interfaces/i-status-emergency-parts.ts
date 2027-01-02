import type { IHttpRequester, ITimer } from '@stainlex/monitor';
import type { IEmergencyValidators, IStatusModule } from '@stainlex/status';
import type { IClock } from '@stainlex/writer-kit';

import type { PageStoreService } from '../services/page-store.service.js';

/** What the commands that write without the admin are built from. There is no database, and no server. */
export interface IStatusEmergencyParts {
  /** The rules and the writer. */
  statusModule: Pick<IStatusModule, 'createEmergencyPublisher'>;
  /** Opens the public store, and refuses one that cannot be used. */
  pageStoreService: Pick<PageStoreService, 'open' | 'assertFits'>;
  /** The compiled schemas of what is read from the store. */
  validators: IEmergencyValidators;
  /** Reads the page from where readers open it, when it moves. */
  httpRequester: IHttpRequester;
  /** The only source of now. */
  clock: IClock;
  /** Waits for a CDN to give the present list of a page that moves. */
  timer: ITimer;
  /** The version of stainlex, for what is written. */
  generator: string;
}
