import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when the private store does not take or give the notes about who left (F50, design part 3 §16.2).
 *
 * @remarks
 * Exit `1`. Whoever left has left all the same: only a restore of an older backup needs the notes.
 */
export class LeaveRecordFailedException extends DomainException {
  readonly code = 'leaveRecordFailed';

  readonly exitCode = 1;

  /**
   * @param problem - what could not be done and what follows, as whole sentences.
   * @param reason - why, without an address or the hash of one.
   */
  constructor(problem: string, reason: string) {
    super(`${problem} ${reason}`);
  }
}
