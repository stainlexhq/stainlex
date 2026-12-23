import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when `push` finds more than one `*.postman_collection.json` under `--out` (F49 design 2 §5.1 step 2, PC-20,
 * D163).
 *
 * @remarks
 * Exit `2`, invalid usage, under the usage code the names page gives it (`stainlex.postmanCollectionFile`): one push
 * updates one collection, so a repository with two APIs gives each its own `--out`. The message names every file
 * found, so the user sees which to move.
 */
export class PostmanCollectionFileAmbiguousException extends DomainException {
  readonly code = 'stainlex.postmanCollectionFile';

  readonly exitCode = 2;

  /**
   * @param outputDirectory - the `--out` directory, as it was given.
   * @param fileNames - the collection files found there, sorted.
   */
  constructor(
    readonly outputDirectory: string,
    readonly fileNames: readonly string[],
  ) {
    super(
      `${outputDirectory} holds ${String(fileNames.length)} collection files (${fileNames.join(', ')}): push uploads one. Give each API its own --out.`,
      [],
    );
  }
}
