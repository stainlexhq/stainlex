import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when `push` finds no `*.postman_collection.json` under `--out` (diagnostic `Postman/CollectionFileMissing`,
 * F49 design 2 §5.1 step 2, D160).
 *
 * @remarks
 * Exit `2`, invalid usage, as `checkDirectoryMissing`: push uploads the file `generate` wrote and never builds one
 * itself, so the fix is to run `generate` first. A missing directory reads the same as an empty one.
 */
export class PostmanCollectionFileMissingException extends DomainException {
  readonly code = 'Postman/CollectionFileMissing';

  readonly exitCode = 2;

  /**
   * @param outputDirectory - the `--out` directory, as it was given.
   */
  constructor(readonly outputDirectory: string) {
    super(`No collection file in ${outputDirectory}: run \`stainlex postman generate\` first.`, []);
  }
}
