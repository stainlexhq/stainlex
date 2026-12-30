import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when `status publish` should publish a restored page that no owner has looked at yet (F50, design part 3 §16.2).
 *
 * @remarks
 * Exit `1`. Nothing was written: the server first takes back what the public page has and the backup does not.
 */
export class PageRestoredException extends DomainException {
  readonly code = 'statusPageRestored';

  readonly exitCode = 1;

  constructor() {
    super(
      'This page was restored from a backup, and no owner has looked at it yet. Publishing it now could show an old page. Start the server and sign in: Home says what to do. Nothing was written.',
    );
  }
}
