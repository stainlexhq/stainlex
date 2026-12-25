import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when an import plan puts `stainlex.yml` where discovery from the start directory would not
 * find it, and plans no workspace file that names it (M19 design §4.2 step 5).
 *
 * @remarks
 * Exit `1`: every importer owes the pipeline a discoverable config, so this is a fault in stainlex,
 * not in the user's input. It is raised before anything is written.
 */
export class ImportConfigUndiscoverableException extends DomainException {
  readonly code = 'importConfigUndiscoverable';

  readonly exitCode = 1;

  /**
   * @param configPath - where the plan puts the config, as a POSIX path.
   * @param startDirectory - where discovery starts, as a POSIX path.
   */
  constructor(
    readonly configPath: string,
    readonly startDirectory: string,
  ) {
    super(
      `The import planned ${configPath}, which discovery from ${startDirectory} would not find, and no workspace file naming it. Nothing was written. This is a bug in stainlex.`,
      [configPath],
    );
  }
}
