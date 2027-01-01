import { SignInRefusal } from '../enums/sign-in-refusal.enum.js';
import { SignInRefusedException } from '../exceptions/sign-in-refused.exception.js';
import type { IFinishedSignIn } from '../interfaces/i-finished-sign-in.js';
import type { IProviderVisit } from '../interfaces/i-provider-visit.js';
import type { ISignInProvider } from '../interfaces/i-sign-in-provider.js';
import type { MemberMatchService } from './member-match.service.js';
import type { SessionService } from './session.service.js';
import type { SignInAttemptService } from './sign-in-attempt.service.js';

/** Takes a person to a provider and back (F50, design part 2 §9.2 and §9.3), to sign in or to add a way to sign in. */
export class ProviderSignInService {
  /**
   * @param attempts - keeps the started sign-ins.
   * @param matches - finds the person.
   * @param sessions - starts the session, and knows who is signed in.
   */
  constructor(
    private readonly attempts: SignInAttemptService,
    private readonly matches: MemberMatchService,
    private readonly sessions: SessionService,
  ) {}

  /**
   * Starts a sign-in.
   *
   * @param request - the request of the browser that leaves.
   * @param provider - where to.
   * @param memberId - the person whose session asks to add this way to sign in; `null` for a plain sign-in.
   * @param returnPath - the page to go on to, as `resolveReturnPath` gave it; `null` for Home.
   * @returns the address to send the browser to, and its cookie.
   * @throws {SignInRefusedException} when the provider does not answer.
   */
  async start(
    request: Request,
    { method }: ISignInProvider,
    memberId: string | null,
    returnPath: string | null = null,
  ): Promise<IProviderVisit> {
    const { attempt, cookie } = await this.attempts.start(
      request,
      method.name,
      memberId,
      returnPath,
    );
    return { address: await method.start(attempt), cookie };
  }

  /**
   * Ends a sign-in: a new session for the person, or one more way to sign in for whoever is signed in.
   *
   * @param provider - whose return address it is.
   * @param request - the request the person came back with.
   * @returns where they go on.
   * @throws {SignInRefusedException} when the attempt, the provider's answer or the rules do not allow it.
   */
  async finish(provider: ISignInProvider, request: Request): Promise<IFinishedSignIn> {
    const { method, newMembers } = provider;
    const { attempt, memberId, returnPath } = await this.attempts.take(request, method.name);
    if (memberId !== null) {
      // On a shared computer somebody else may have signed in since. The way in must not become theirs, nor go to another.
      const session = await this.sessions.readSession(request);
      if (session?.member.id !== memberId) {
        throw new SignInRefusedException(SignInRefusal.attemptOver);
      }
      await this.matches.addMethod(await method.finish(attempt, request.url), memberId);
      return { path: '/me?done=added', cookies: null };
    }
    const identity = await method.finish(attempt, request.url);
    const matchedId = await this.matches.match(identity, newMembers);
    const cookies = await this.sessions.startSession(request, matchedId, method.name);
    return { path: returnPath, cookies };
  }
}
