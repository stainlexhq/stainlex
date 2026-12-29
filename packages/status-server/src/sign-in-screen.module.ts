import type { IAdminHandlerOptions } from './interfaces/i-admin-handler-options.js';
import type { ISignInRoutesParts } from './interfaces/i-sign-in-routes-parts.js';
import type { IStatusServerModuleParts } from './interfaces/i-status-server-module-parts.js';
import { EmailLinkScreenService } from './services/email-link-screen.service.js';
import { MemberMatchService } from './services/member-match.service.js';
import type { MemberService } from './services/member.service.js';
import { ProviderSignInService } from './services/provider-sign-in.service.js';
import { SignInAttemptService } from './services/sign-in-attempt.service.js';
import { SignInScreenService } from './services/sign-in-screen.service.js';
import { createSignInProviders } from './sign-in-providers.module.js';

/**
 * Builds the sign-in screen, with every method that `status.yml` switches on (F50, design part 2 §9.2 and §9.4).
 *
 * @param options - what the host sets.
 * @param routesParts - what the pages of the sign-in links work with too.
 * @param members - finds the people.
 * @param parts - make the secrets and the ids, and tell the time.
 * @returns the screen.
 */
export function createSignInScreen(
  { store, adminUrl, reportFailure, signIn = {}, fetchFromProvider = fetch }: IAdminHandlerOptions,
  { sessions, shell, reader, emailLinks }: ISignInRoutesParts,
  members: MemberService,
  { clock, random, secretSource }: IStatusServerModuleParts,
): SignInScreenService {
  const providers = createSignInProviders(signIn, fetchFromProvider, reportFailure);
  return new SignInScreenService({
    providers,
    emailLink:
      emailLinks === null
        ? null
        : new EmailLinkScreenService(emailLinks, shell, reader, providers.length > 0),
    signIns: new ProviderSignInService(
      new SignInAttemptService(store, secretSource, clock, adminUrl),
      new MemberMatchService(store, members, clock, random),
      sessions,
    ),
    reader,
    shell,
    reportFailure,
  });
}
