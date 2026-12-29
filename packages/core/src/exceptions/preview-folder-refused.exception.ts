import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when `status preview` would write among files that are not a preview's (F50, design appendix §C).
 *
 * @remarks
 * Exit `2`. Nothing was written.
 */
export class PreviewFolderRefusedException extends DomainException {
  readonly code = 'previewFolderRefused';

  readonly exitCode = 2;

  /**
   * @param folder - the absolute folder.
   * @param reason - why not, as a whole sentence.
   */
  constructor(folder: string, reason: string) {
    super(
      `The preview was not written to ${folder}. ${reason} Name an empty folder, or one that is not there yet, with --out.`,
      [folder],
    );
  }
}
