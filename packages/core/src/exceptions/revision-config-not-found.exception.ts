import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when the revision on one side of a diff holds no config, so there is nothing to compare.
 *
 * @remarks
 * Exit `2`, invalid usage, as for a missing config in the working tree. It is its own exception
 * because the advice differs: nobody can run `stainlex init` in a past revision.
 */
export class RevisionConfigNotFoundException extends DomainException {
  readonly code = 'revisionConfigNotFound';

  readonly exitCode = 2;

  /**
   * @param side - `base` or `head`.
   * @param revision - the revision, as the user named it.
   * @param configOverride - the `--config` value, or `null`.
   */
  constructor(
    readonly side: string,
    readonly revision: string,
    configOverride: string | null,
  ) {
    super(
      `The ${side} of the diff, ${revision}, has no config${configOverride === null ? '' : ` at ${configOverride}`}, so there is nothing to compare. Name a revision that has one.`,
    );
  }
}
