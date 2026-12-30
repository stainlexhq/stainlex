import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when a restored database is of another page than the one in the public store (F50, design part 3 §16.2).
 *
 * @remarks
 * Exit `1`. Nothing is published, so readers keep the page they have.
 */
export class OtherPagePublishedException extends DomainException {
  readonly code = 'statusOtherPagePublished';

  readonly exitCode = 1;

  /**
   * @param restoredName - the name of the page in the database.
   * @param publishedName - the name of the page in the store.
   */
  constructor(restoredName: string, publishedName: string) {
    super(
      `The restored database is of the page "${restoredName}", and the store of publishTo holds another one, "${publishedName}". Restore a backup of that page, or set publishTo to the store of this one.`,
    );
  }
}
