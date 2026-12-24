/**
 * Raised when a fix patch's `move` operation carries no destination key path.
 *
 * @remarks
 * Deliberately not a `DomainException`: a patch is built by stainlex, so a `move` whose `value` is
 * not a string is a fault in stainlex's own diagnostic, an internal fault the CLI reports with
 * exit `3`. It is raised before the operation edits anything, because falling through would delete
 * the key it was meant to move.
 */
export class FixPatchMoveDestinationInvalidException extends Error {
  /**
   * @param keyPath - the key path the `move` was to relocate.
   */
  constructor(readonly keyPath: string) {
    super(
      `The fix patch's move of ${keyPath} names no destination key path, so nothing was edited`,
    );
    this.name = new.target.name;
  }
}
