import type { IStatusStore } from '@stainlex/status';

import type { IStatusServerModuleParts } from './interfaces/i-status-server-module-parts.js';
import { KnownBrowserService } from './services/known-browser.service.js';
import { SessionService } from './services/session.service.js';

/**
 * Builds what makes, reads and ends the sessions of the admin (F50, design part 2 §9.3).
 *
 * @param store - where the sessions are.
 * @param parts - make the secrets, and tell the time.
 * @returns the sessions.
 */
export function createSessionService(
  store: IStatusStore,
  { clock, secretSource }: Pick<IStatusServerModuleParts, 'clock' | 'secretSource'>,
): SessionService {
  const knownBrowsers = new KnownBrowserService(store.reader, secretSource);
  return new SessionService(store, secretSource, clock, knownBrowsers);
}
