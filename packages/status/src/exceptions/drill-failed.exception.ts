import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when a drill cannot leave its record in the public store: in an outage nothing could be written either (F50, design
 * part 1 §5.4, "Rehearsal").
 *
 * @remarks
 * Exit `1`. Readers see no difference.
 */
export class DrillFailedException extends DomainException {
  readonly code = 'Status/PublishFailed';

  readonly exitCode = 1;

  /** @param reason - the store's own words. */
  constructor(reason: string) {
    super(
      `The drill failed, because the store could not be written to. In an outage your change could not be published either. Check that your key may write to the store. The store said: ${reason}`,
    );
  }
}
