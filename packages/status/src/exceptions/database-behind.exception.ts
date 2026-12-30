import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when the published page has changes that this database does not know (F50, design part 3 §16.2, appendix 2 §H):
 * somebody has put an old copy of it in place, and publishing it would take the page back in time.
 *
 * @remarks
 * Exit `1`. Nothing was written to the store, and readers keep the page as it is.
 */
export class DatabaseBehindException extends DomainException {
  readonly code = 'Status/DatabaseBehind';

  readonly exitCode = 1;

  constructor() {
    super(
      'The published page has changes that are not in this database. It looks as if an old copy of the database was put in place by hand. Nothing is published, also not what is saved from now on, and readers keep the page as it is. Stop the server, and run `stainlex status restore` on that file: it takes back what is missing.',
    );
  }
}
