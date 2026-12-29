import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when the page was published from a newer state of this database (F50, design part 3 §16.2, appendix 2 §H): somebody
 * has put an old copy of it in place, and publishing it would take the page back in time.
 *
 * @remarks
 * Exit `1`. Nothing was written, neither to the store nor to the database, and readers keep the page as it is.
 */
export class DatabaseBehindException extends DomainException {
  readonly code = 'Status/DatabaseBehind';

  readonly exitCode = 1;

  /**
   * @param revision - the revision of the page in the database.
   * @param publishedRevision - the one an admin published last.
   */
  constructor(
    readonly revision: number,
    readonly publishedRevision: number,
  ) {
    super(
      `The database is older than the published page: it is at revision ${String(revision)}, and revision ${String(publishedRevision)} was published. It looks as if an old copy of it was put in place by hand. Nothing is published, and readers keep the page as it is. Stop the server, and run \`stainlex status restore\` on that file.`,
    );
  }
}
