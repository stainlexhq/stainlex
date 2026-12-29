import type { IStatusReader, LogLine } from '@stainlex/status';

import type { AdminShellService } from '../services/admin-shell.service.js';
import type { EmailLinkScreenService } from '../services/email-link-screen.service.js';
import type { ProviderSignInService } from '../services/provider-sign-in.service.js';
import type { ISignInProvider } from './i-sign-in-provider.js';

/** What the sign-in screen is built from. */
export interface ISignInScreenParts {
  /** The providers that are on, in the order of their buttons. */
  providers: readonly ISignInProvider[];
  /** Asks for a link by email; `null` when `status.yml` does not switch it on, or no mail can be sent. */
  emailLink: EmailLinkScreenService | null;
  /** Starts and ends a sign-in. */
  signIns: ProviderSignInService;
  /** Reads the name of the page. */
  reader: IStatusReader;
  /** Draws the pages. */
  shell: AdminShellService;
  /** Told, in one line, of a sign-in that failed at the provider. */
  reportFailure: (line: LogLine) => void;
}
