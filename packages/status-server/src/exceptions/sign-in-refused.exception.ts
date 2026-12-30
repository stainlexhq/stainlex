import { DomainException } from '@stainlex/diagnostics';

import { signInRefusalWords } from '../constants/sign-in-refusal-words.constant.js';
import type { SignInRefusal } from '../enums/sign-in-refusal.enum.js';

/**
 * Raised when nobody is signed in: the attempt, the provider's answer or the method's rule does not allow it (F50, design
 * part 2 §9.2 and §9.3). The message is for the person.
 */
export class SignInRefusedException extends DomainException {
  readonly code = 'signInRefused';

  readonly exitCode = 1;

  /**
   * @param refusal - why, which picks the words.
   * @param detail - for the log of the host: the error code of the provider or of the library, such as `invalid_client`
   *   for a secret that has run out. Never a value, a token or a person.
   * @param knownIssuers - for `knownByAnotherMethod`, the providers the person already signs in with.
   */
  constructor(
    readonly refusal: SignInRefusal,
    readonly detail: string | null = null,
    readonly knownIssuers: readonly string[] = [],
  ) {
    super(signInRefusalWords[refusal].text);
  }
}
