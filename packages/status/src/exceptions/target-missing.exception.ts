import { DomainException } from '@stainlex/diagnostics';

import { ChangeTargetKind } from '../enums/change-target-kind.enum.js';

/** What a person calls each kind of thing. */
const kindWords: Record<ChangeTargetKind, string> = {
  [ChangeTargetKind.page]: 'page',
  [ChangeTargetKind.componentGroup]: 'group',
  [ChangeTargetKind.component]: 'component',
  [ChangeTargetKind.incident]: 'incident',
  [ChangeTargetKind.member]: 'person',
  [ChangeTargetKind.apiToken]: 'API key',
  [ChangeTargetKind.emergencyFile]: 'change made without the admin',
  [ChangeTargetKind.linkedPage]: 'line of the list of status pages',
  [ChangeTargetKind.template]: 'template',
  [ChangeTargetKind.subscriber]: 'subscriber',
};

/**
 * Raised when a change names something that is not there: it never was, or somebody deleted or archived it (F50, design
 * part 1 §4.2).
 *
 * @remarks
 * Exit `1`. Nothing was written.
 */
export class TargetMissingException extends DomainException {
  readonly code = 'Status/TargetMissing';

  readonly exitCode = 1;

  /** Why it is refused, as the end of a sentence. */
  readonly reasonText: string;

  /** @param targetKind - what kind of thing is missing. */
  constructor(readonly targetKind: ChangeTargetKind) {
    const reasonText = `the ${kindWords[targetKind]} does not exist, or it was deleted or archived. Look at the page as it is now.`;
    super(`Nothing was saved, because ${reasonText}`);
    this.reasonText = reasonText;
  }
}
