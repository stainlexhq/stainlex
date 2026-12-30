import { DomainException } from '@stainlex/diagnostics';

import { memberChangeRefusalWords } from '../constants/people-words.constant.js';
import type { MemberChangeRefusal } from '../enums/member-change-refusal.enum.js';

/**
 * Raised when an owner's change to a person cannot be made (F50, design part 2 §9.3). Nothing was written, the change log
 * included.
 */
export class MemberChangeRefusedException extends DomainException {
  readonly code = 'memberChangeRefused';

  readonly exitCode = 1;

  /** @param refusal - the reason. */
  constructor(readonly refusal: MemberChangeRefusal) {
    super(memberChangeRefusalWords[refusal]);
  }
}
