import { DomainException } from '@stainlex/diagnostics';

/** Raised when a list of subscribers cannot be imported as it is (F50, design part 3 §13). Nobody of it was. */
export class SubscriberListRefusedException extends DomainException {
  readonly code = 'subscriberListRefused';

  readonly exitCode = 2;

  /** @param reason - what is wrong and what to do, as whole sentences. */
  constructor(reason: string) {
    super(`${reason} Nobody was imported.`);
  }
}
