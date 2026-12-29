import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when a command needs the status page and the database has none yet (F50, design part 1 §0.1).
 *
 * @remarks
 * Exit `1`. Nothing was written.
 */
export class StatusPageMissingException extends DomainException {
  readonly code = 'statusPageMissing';

  readonly exitCode = 1;

  constructor() {
    super(
      'There is no status page in this database yet. Sign in to the admin and set the page up first. `stainlex status sign-in-link` prints the link for it.',
    );
  }
}
