import { DomainException } from '@stainlex/diagnostics';

/** Raised when a check of `status doctor` does not come to its end (F50, design part 3 §16.1). */
export class DoctorCheckTimedOutException extends DomainException {
  readonly code = 'doctorCheckTimedOut';

  readonly exitCode = 1;

  /** @param timeoutMs - how long it was waited for. */
  constructor(timeoutMs: number) {
    super(`There was no answer within ${String(timeoutMs / 1000)} seconds.`);
  }
}
