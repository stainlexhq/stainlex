import type { IStatusReader } from '@stainlex/status';

import type { AdminShellService } from '../services/admin-shell.service.js';
import type { EmailLinkService } from '../services/email-link.service.js';
import type { SessionService } from '../services/session.service.js';
import type { SignInLinkService } from '../services/sign-in-link.service.js';

/** What the pages of the sign-in links work with. */
export interface ISignInRoutesParts {
  /** Knows the links of the host. */
  links: SignInLinkService;
  /** Knows the links by email; `null` when they are off. */
  emailLinks: EmailLinkService | null;
  /** Starts and ends the sessions. */
  sessions: SessionService;
  /** Draws the pages. */
  shell: AdminShellService;
  /** Reads the name of the page. */
  reader: IStatusReader;
}
