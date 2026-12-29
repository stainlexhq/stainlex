import type { ISignInAttempt } from '../interfaces/i-sign-in-attempt.js';
import type { ISignInIdentity } from '../interfaces/i-sign-in-identity.js';

/**
 * One way to sign in to the admin (F50, design part 1 §3, part 2 §9.2): an OpenID Connect provider, GitHub, or a link by
 * email.
 *
 * @remarks
 * A method says who a person is. Whether that person is a member, and with which role, is the caller's to decide.
 */
export interface ISignInMethod {
  /** The method's name in the routes and in `session.method`, such as `google`. */
  readonly name: string;

  /**
   * Starts a sign-in.
   *
   * @param attempt - the attempt, already kept.
   * @returns the provider's address to send the browser to; `null` when the person goes on from their mailbox.
   * @remarks
   * Do not redirect a posted form to it: with our `form-action 'self'`, Chrome and Safari block the redirect too. Answer
   * the form with a page of ours that goes there by itself, `<meta http-equiv="refresh">`, and has a link beside it. That
   * is no form any more, so it needs neither a script nor a wider policy.
   */
  start(attempt: ISignInAttempt): Promise<string | null>;

  /**
   * Ends a sign-in: checks the answer against the attempt and against the method's own rule, such as the one Workspace
   * domain or the one organisation.
   *
   * @param attempt - the attempt the answer names, not used before and still valid.
   * @param answerAddress - the full address the browser came back to, with the provider's answer in its query.
   * @returns who came back.
   * @throws DomainException when the answer is not genuine, or the rule does not let this person in.
   */
  finish(attempt: ISignInAttempt, answerAddress: string): Promise<ISignInIdentity>;
}
