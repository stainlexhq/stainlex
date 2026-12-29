import type { ISignInAttempt } from '../interfaces/i-sign-in-attempt.js';
import type { ISignInMethod } from './sign-in-method.port.js';

/** A way to sign in on the pages of a provider (F50, design part 2 §9.2), so there is always an address to go to. */
export interface IProviderSignInMethod extends ISignInMethod {
  /** The issuer of the identities it gives, to tell with which provider a person signs in already. */
  readonly issuer: string;

  /** @inheritdoc */
  start(attempt: ISignInAttempt): Promise<string>;
}
