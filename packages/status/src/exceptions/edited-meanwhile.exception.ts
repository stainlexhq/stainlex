import { DomainException } from '@stainlex/diagnostics';

import type { IChangeRecord } from '../interfaces/i-change-record.js';
import type { IChangeText } from '../interfaces/i-change-text.js';

/**
 * Raised when a person must look again before a change is made: the same thing was changed since the form was opened, or
 * the page went on changing through every retry (F50, design part 1 §4.2).
 *
 * @remarks
 * Exit `1`. Nothing was written. It carries both sides, so a screen can show what was written meanwhile beside the
 * person's own text. To go ahead, the person sends the change again with the revision they have now seen. The message holds
 * no text of either side, because messages reach logs.
 */
export class EditedMeanwhileException extends DomainException {
  readonly code = 'Status/EditedMeanwhile';

  readonly exitCode = 1;

  /**
   * @param ownTexts - what the person typed or chose, unchanged.
   * @param changesMeanwhile - what was done to the same thing since, oldest first, each with its texts, maker and time;
   *   empty when the page was busy, or when the log cannot say.
   * @param isPageBusy - whether other changes came first at every retry, though none is known to concern the same thing:
   *   the same change may simply be sent again.
   */
  constructor(
    readonly ownTexts: readonly IChangeText[],
    readonly changesMeanwhile: readonly IChangeRecord[],
    readonly isPageBusy = false,
  ) {
    super(
      isPageBusy
        ? 'Nothing was saved, because other changes to the page kept coming first. Send your change again.'
        : 'Nothing was saved, because the page was changed in the meantime. Look at it as it is now, then send your change again.',
    );
  }
}
