import { DomainException } from '@stainlex/diagnostics';

import { SignInLinkRefusal } from '../enums/sign-in-link-refusal.enum.js';

/** What the person at the terminal is told for each reason. No text repeats the address: it could end in a log. */
const refusalTexts: Readonly<Record<SignInLinkRefusal, string>> = {
  [SignInLinkRefusal.emailUnreadable]:
    '--email is not an email address. Write it like name@example.com.',
  [SignInLinkRefusal.roleNeeded]:
    'Nobody who may sign in has that email address, and there is an owner already. Say what the person may do with --role owner, --role editor or --role reader.',
  [SignInLinkRefusal.ownerNeeded]:
    'The status page needs an owner, and there is no other one. Leave out --role, or use --role owner.',
};

/**
 * Raised when a sign-in link cannot be made as it was asked for (F50, design part 2 §9.5).
 *
 * @remarks
 * Exit `2`, invalid usage. Nothing was written.
 */
export class SignInLinkRefusedException extends DomainException {
  readonly code = 'signInLinkRefused';

  readonly exitCode = 2;

  /** @param refusal - the reason. */
  constructor(readonly refusal: SignInLinkRefusal) {
    super(refusalTexts[refusal]);
  }
}
