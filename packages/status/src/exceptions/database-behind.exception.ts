import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when the published page has changes that this database does not know (F50, design part 3 §16.2, appendix 2 §H):
 * somebody has put an old copy of it in place, and publishing it would take the page back in time.
 *
 * @remarks
 * The message to the team keeps 300 characters, so this one says it all within them. A key that got out is named too, since whoever has
 * it can write such a `publish.json`.
 *
 * Exit `1`. Nothing was written to the store, and readers keep the page as it is.
 */
export class DatabaseBehindException extends DomainException {
  readonly code = 'Status/DatabaseBehind';

  readonly exitCode = 1;

  constructor() {
    super(
      'Nothing is published: the page has changes that are not in this database. If an old copy of it was put in place, stop the server and run `stainlex status restore` on that file. If not, somebody else may have the key of the publishTo store: make a new key, then put an earlier publish.json back.',
    );
  }
}
