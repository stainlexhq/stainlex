import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when a change carries the id of an earlier, different change (F50, design part 1 §4.2).
 *
 * @remarks
 * Exit `1`. Nothing was written. Answering with the earlier change's result would tell the caller that something was done
 * which was not, and could show one caller another's change.
 */
export class ChangeIdReusedException extends DomainException {
  readonly code = 'Status/ChangeIdReused';

  readonly exitCode = 1;

  constructor() {
    super(
      'Nothing was saved, because the id of this change already belongs to a different one. Send it again with a new id.',
    );
  }
}
