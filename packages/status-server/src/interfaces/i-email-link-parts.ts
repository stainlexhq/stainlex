import type { IStatusStore, LogLine } from '@stainlex/status';
import type { IClock } from '@stainlex/writer-kit';

import type { ISecretSource } from '../ports/secret-source.port.js';
import type { EmailLinkSignInMethod } from '../services/email-link.sign-in-method.js';
import type { KnownBrowserService } from '../services/known-browser.service.js';
import type { MemberMatchService } from '../services/member-match.service.js';
import type { RateLimitService } from '../services/rate-limit.service.js';
import type { SessionService } from '../services/session.service.js';
import type { IAdminMailOptions } from './i-admin-mail-options.js';

/** What the links by email work with. */
export interface IEmailLinkParts extends Pick<IAdminMailOptions, 'runAfterAnswer'> {
  /** Where the links are. */
  store: IStatusStore;
  /** Knows who may have a link, and sends it. */
  method: EmailLinkSignInMethod;
  /** Holds the limits of a typed address and of a mailbox. */
  rateLimits: RateLimitService;
  /** Knows the browsers in which a person has signed in before. */
  knownBrowsers: KnownBrowserService;
  /** Remembers that a person signs in by email. */
  matches: MemberMatchService;
  /** Starts the session. */
  sessions: SessionService;
  /** Makes the tokens and the secrets of the browsers. */
  secretSource: ISecretSource;
  /** The only source of now. */
  clock: IClock;
  /** `adminUrl` of `status.yml`, which the links begin with. */
  adminUrl: string;
  /** Told, in one line, of a mail that was not sent. */
  reportFailure: (line: LogLine) => void;
}
