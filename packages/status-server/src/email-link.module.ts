import type { IAdminHandlerOptions } from './interfaces/i-admin-handler-options.js';
import type { IStatusServerModuleParts } from './interfaces/i-status-server-module-parts.js';
import { EmailLinkService } from './services/email-link.service.js';
import { EmailLinkSignInMethod } from './services/email-link.sign-in-method.js';
import { KnownBrowserService } from './services/known-browser.service.js';
import { MemberMatchService } from './services/member-match.service.js';
import type { MemberService } from './services/member.service.js';
import { RateLimitService } from './services/rate-limit.service.js';
import type { SessionService } from './services/session.service.js';
import { SignInMailService } from './services/sign-in-mail.service.js';

/**
 * Builds the sign-in links by email (F50, design part 2 §9.4).
 *
 * @param options - what the host sets.
 * @param sessions - starts the sessions.
 * @param members - finds the people.
 * @param parts - make the tokens and tell the time.
 * @returns the links; `null` when `status.yml` does not switch them on, or no mail can be sent.
 */
export function createEmailLinks(
  { store, adminUrl, signIn, mail, reportFailure }: IAdminHandlerOptions,
  sessions: SessionService,
  members: MemberService,
  { clock, random, secretSource }: IStatusServerModuleParts,
): EmailLinkService | null {
  if (signIn?.emailLink !== true || mail === undefined || mail === null) {
    return null;
  }
  return new EmailLinkService({
    store,
    method: new EmailLinkSignInMethod(
      store.reader,
      new SignInMailService(store.reader, mail.mailer),
    ),
    rateLimits: new RateLimitService(store, clock),
    matches: new MemberMatchService(store, members, clock, random),
    knownBrowsers: new KnownBrowserService(store.reader, secretSource),
    sessions,
    secretSource,
    clock,
    adminUrl,
    runAfterAnswer: mail.runAfterAnswer,
    reportFailure,
  });
}
