import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when an upgrade of the status database failed and was rolled back (F50, design part 3 §16.3).
 *
 * @remarks
 * Exit `1`. The database is as it was before, so the release the message names still runs on it.
 */
export class SchemaStepFailedException extends DomainException {
  readonly code = 'Status/SchemaStepFailed';

  readonly exitCode = 1;

  /**
   * @param targetVersion - the schema version the upgrade was to reach.
   * @param lastReleaseBefore - the last stainlex release that runs on the schema as it is; `null` for a new database.
   * @param reason - what the database said.
   * @param copyPath - the copy of the database from before the upgrade; `null` when none was made.
   */
  constructor(
    targetVersion: number,
    lastReleaseBefore: string | null,
    reason: string,
    copyPath: string | null = null,
  ) {
    const advice =
      lastReleaseBefore === null
        ? 'The database is new, so there is no earlier version to return to.'
        : `Return to stainlex ${lastReleaseBefore}, which runs on the database as it is.`;
    const copyNote =
      copyPath === null
        ? ''
        : ` Readers still get the page as it was. A copy of the database from before is at ${copyPath}.`;
    super(
      `The status database could not be brought to schema ${String(targetVersion)}, and nothing was changed: ${reason}. ${advice}${copyNote}`,
      copyPath === null ? [] : [copyPath],
    );
  }
}
