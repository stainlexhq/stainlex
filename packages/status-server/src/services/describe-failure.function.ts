import { DomainException } from '@stainlex/diagnostics';

/**
 * Says why something failed, for the log, the team and the admin (F50, design part 3 §17).
 *
 * @param error - what was thrown.
 * @returns the message of a failure that stainlex raised on purpose, which is written for people; of any other error only
 *   its name, because its text can hold a secret.
 */
export function describeFailure(error: unknown): string {
  if (error instanceof DomainException) {
    return error.message;
  }
  return `An internal fault: ${error instanceof Error ? error.name : typeof error}.`;
}
