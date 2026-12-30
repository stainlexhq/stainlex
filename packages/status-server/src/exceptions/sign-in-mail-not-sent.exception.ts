import { DomainException } from '@stainlex/diagnostics';

/** Raised when the mail provider did not take the mail with a sign-in link (F50, design part 2 §9.4). It is for the host. */
export class SignInMailNotSentException extends DomainException {
  readonly code = 'signInMailNotSent';

  readonly exitCode = 1;

  /** @param reason - the provider's words, with every address and secret removed. */
  constructor(readonly reason: string) {
    super(reason);
  }
}
