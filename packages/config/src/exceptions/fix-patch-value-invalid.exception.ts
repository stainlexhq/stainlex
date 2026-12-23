import type { FixOperationKind } from '@stainlex/diagnostics';

/**
 * Raised when a fix patch's `expand` or `append` operation carries no string value: the key an
 * `expand` holds the scalar under, or the string an `append` adds (M18 task 1313).
 *
 * @remarks
 * Deliberately not a `DomainException`, as `FixPatchMoveDestinationInvalidException` is not: a patch
 * is built by stainlex, so such an operation is a fault in stainlex's own diagnostic, an internal
 * fault the CLI reports with exit `3`. It is raised before the operation edits anything.
 */
export class FixPatchValueInvalidException extends Error {
  /**
   * @param kind - the operation's kind.
   * @param keyPath - the key path it was to edit.
   */
  constructor(
    readonly kind: FixOperationKind,
    readonly keyPath: string,
  ) {
    super(`The fix patch's ${kind} of ${keyPath} carries no string value, so nothing was edited`);
    this.name = new.target.name;
  }
}
