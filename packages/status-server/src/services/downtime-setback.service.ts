import {
  ChangeRefusal,
  ChangeRefusedException,
  ChangeTargetKind,
  EditedMeanwhileException,
  TargetMissingException,
} from '@stainlex/status';

import { downtimeWords } from '../constants/downtime-words.constant.js';
import { incidentWords } from '../constants/incident-words.constant.js';
import type { IIncidentSetback } from '../interfaces/i-incident-setback.js';
import type { ISignedInMember } from '../interfaces/i-signed-in-member.js';
import type { ChangeSetbackService } from './change-setback.service.js';

const { conflict: words, errors: errorWords } = downtimeWords;
const { errors: textWords } = incidentWords;

/** The field and the words for each refusal that a field of the form can mend. */
const fieldErrors: ReadonlyMap<ChangeRefusal, readonly [string, string]> = new Map([
  [ChangeRefusal.nameMissing, ['name', textWords.nameMissing]],
  [ChangeRefusal.nameTooLong, ['name', textWords.nameTooLong]],
  [ChangeRefusal.messageMissing, ['message', textWords.messageMissing]],
  [ChangeRefusal.messageTooLong, ['message', textWords.messageTooLong]],
  [ChangeRefusal.momentOutOfRange, ['startDate', textWords.yearOutOfRange]],
  [ChangeRefusal.windowBackwards, ['length', errorWords.windowBackwards]],
]);

/** Says why a change to a downtime was not made, when the person can look and decide (F50, design part 1 §4.2). */
export class DowntimeSetbackService {
  /** @param setbacks - says what is the same for every kind of thing. */
  constructor(private readonly setbacks: ChangeSetbackService) {}

  /**
   * Turns what a write threw into what the screen says.
   *
   * @param error - what the write threw.
   * @param member - the person.
   * @param hasText - whether the form holds something the person wrote; a button of one press holds nothing.
   * @returns the setback; rejects with the error itself when it is none.
   */
  async describe(
    error: unknown,
    member: ISignedInMember,
    hasText: boolean,
  ): Promise<IIncidentSetback> {
    const errors = findFieldErrors(error);
    if (errors.size > 0) {
      return { title: textWords.title, text: textWords.text, errors };
    }
    const text = hasText ? words.mineKept : words.notDone;
    if (error instanceof ChangeRefusedException) {
      const isBegun = error.refusal === ChangeRefusal.downtimeBegun;
      return { title: isBegun ? words.begunTitle : words.notPossible, text, errors };
    }
    const setback = await this.setbacks.describe(error, words.subject, member);
    const isOvertaken = error instanceof EditedMeanwhileException && !error.isPageBusy;
    return { title: setback.title, text: isOvertaken ? text : setback.text, errors };
  }
}

/** @returns what is wrong, by the name of the field; nothing when no field can mend it. */
function findFieldErrors(error: unknown): ReadonlyMap<string, string> {
  if (error instanceof TargetMissingException && error.targetKind === ChangeTargetKind.component) {
    return new Map([['part', errorWords.partGone]]);
  }
  const fieldError =
    error instanceof ChangeRefusedException ? fieldErrors.get(error.refusal) : undefined;
  return new Map(fieldError === undefined ? [] : [fieldError]);
}
