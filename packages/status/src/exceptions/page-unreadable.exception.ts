import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when a page is to move to another store and nobody can read what is published now (F50, design appendix §C, `publish
 * --to`): then nobody can tell whether this database is an old copy.
 *
 * @remarks
 * Exit `1`. Nothing was written. It has the code of an old copy, since that is what cannot be ruled out.
 */
export class PageUnreadableException extends DomainException {
  readonly code = 'Status/DatabaseBehind';

  readonly exitCode = 1;

  /** @param address - where readers open the page. */
  constructor(address: string) {
    super(
      `Nothing was published: the publish.json of the page can be read neither at ${address} nor in its old store, so nobody can tell whether this database lacks changes that readers have seen. Try again when one of the two answers. If you know that this database is the newest one, or that its page is better than none, add --allow-older.`,
    );
  }
}
