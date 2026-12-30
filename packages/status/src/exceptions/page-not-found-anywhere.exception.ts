import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when a page is to move without the admin, and neither its old store nor its public address gives it (F50, design
 * appendix §C, `publish --to`).
 *
 * @remarks
 * Exit `1`. Nothing was written.
 */
export class PageNotFoundAnywhereException extends DomainException {
  readonly code = 'Status/PublishFailed';

  readonly exitCode = 1;

  /**
   * @param faults - what kept each place from giving the page, as whole sentences.
   * @param commandLine - the line that publishes from the database.
   */
  constructor(faults: readonly string[], commandLine: string) {
    super(
      `The page could not be moved, because no copy of it can be read, and the new store holds none. ${faults.join(' ')} Nothing was written. Run the command again when one of them answers. If you have the database of the page or a backup of it, publish from that: ${commandLine}`,
    );
  }
}
