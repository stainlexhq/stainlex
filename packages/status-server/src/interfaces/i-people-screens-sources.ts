import type { IStatusStore } from '@stainlex/status';

import type { SessionService } from '../services/session.service.js';
import type { IOwnAccountScreenParts } from './i-own-account-screen-parts.js';

/** What the screens of the people are built from, beside the parts of the module. */
export interface IPeopleScreensSources extends Omit<
  IOwnAccountScreenParts,
  'changeForms' | 'memberChanges'
> {
  /** The store of the open status database. */
  store: IStatusStore;
  /** `adminUrl` of `status.yml`. */
  adminUrl: string;
  /** Ends the sessions of somebody who is switched off. */
  sessions: SessionService;
}
