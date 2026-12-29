import {
  ChangeActorKind,
  ChangeRefusal,
  ChangeRefusedException,
  ChangeTargetKind,
  EditedMeanwhileException,
  type IChangeActor,
  type IChangeRecord,
  TargetMissingException,
} from '@stainlex/status';

import { changeWords } from '../constants/change-words.constant.js';
import { incidentWords } from '../constants/incident-words.constant.js';
import type { IIncidentSetback } from '../interfaces/i-incident-setback.js';
import type { ISignedInMember } from '../interfaces/i-signed-in-member.js';
import type { ChangeSetbackService } from './change-setback.service.js';
import type { MemberService } from './member.service.js';

const { conflict: words, errors: errorWords } = incidentWords;

/** The field and the words for each refusal that a field of a form can mend. */
const fieldErrors: ReadonlyMap<ChangeRefusal, readonly [string, string]> = new Map([
  [ChangeRefusal.nameMissing, ['name', errorWords.nameMissing]],
  [ChangeRefusal.nameTooLong, ['name', errorWords.nameTooLong]],
  [ChangeRefusal.messageMissing, ['message', errorWords.messageMissing]],
  [ChangeRefusal.messageTooLong, ['message', errorWords.messageTooLong]],
  [ChangeRefusal.claimAfterResolving, ['parts', errorWords.claimAfterResolving]],
  [ChangeRefusal.timeInFuture, ['startTime', errorWords.timeToCome]],
  [ChangeRefusal.timeOutOfOrder, ['startTime', errorWords.startTooLate]],
]);

/** Says why a change to an incident was not made, when the person can look and send it again (F50, design part 1 §4.2). */
export class IncidentSetbackService {
  /**
   * @param members - knows what people are called.
   * @param setbacks - says what is the same for every kind of thing.
   */
  constructor(
    private readonly members: MemberService,
    private readonly setbacks: ChangeSetbackService,
  ) {}

  /**
   * Turns what a write threw into what the screen says.
   *
   * @param error - what the write threw.
   * @param member - the person.
   * @param hasText - whether the form holds a text of the person's own.
   * @returns the setback; rejects with the error itself when it is none.
   */
  async describe(
    error: unknown,
    member: ISignedInMember,
    hasText: boolean,
  ): Promise<IIncidentSetback> {
    const errors = this.findFieldErrors(error);
    if (errors.size > 0) {
      return { title: errorWords.title, text: errorWords.text, errors };
    }
    if (error instanceof ChangeRefusedException) {
      return { title: error.message, text: hasText ? words.mineKept : '', errors };
    }
    if (error instanceof EditedMeanwhileException && !error.isPageBusy) {
      const title = await this.describeMakers(error.changesMeanwhile, member);
      return { title, text: hasText ? words.mineKept : words.notDone, errors };
    }
    const { title, text } = await this.setbacks.describe(error, '', member);
    return { title, text, errors };
  }

  /** @returns what is wrong, by the name of the field; nothing when no field can mend it. */
  private findFieldErrors(error: unknown): ReadonlyMap<string, string> {
    if (
      error instanceof TargetMissingException &&
      error.targetKind === ChangeTargetKind.component
    ) {
      return new Map([['parts', errorWords.partGone]]);
    }
    const fieldError =
      error instanceof ChangeRefusedException ? fieldErrors.get(error.refusal) : undefined;
    return new Map(fieldError === undefined ? [] : [fieldError]);
  }

  /** @returns who did something to the incident meanwhile, and what, in one sentence. */
  private async describeMakers(
    changes: readonly IChangeRecord[],
    member: ISignedInMember,
  ): Promise<string> {
    if (changes.length === 0) {
      return words.changedBySomething;
    }
    const isPosted = changes.every(({ action }) => action === 'addUpdate');
    const others = changes.map(({ actor }) => actor).filter(({ id }) => id !== member.id);
    if (others.length === 0) {
      return isPosted ? words.postedByYou : words.changedByYou;
    }
    const names = (await this.readNames(others)).join(words.and);
    return isPosted ? words.postedByOthers(names) : words.changedByOthers(names);
  }

  /**
   * Says what the makers of some changes are called.
   *
   * @param actors - the makers, each any number of times.
   * @returns their names, each once: a person's own, or what kind of thing it was.
   */
  private async readNames(actors: readonly IChangeActor[]): Promise<string[]> {
    const names = await this.members.readNames(actors.flatMap(({ id }) => id ?? []));
    return [...new Set(actors.map((actor) => describeActor(actor, names)))];
  }
}

/** @returns a person's name, or what kind of thing made a change. */
export function describeActor(
  { kind, id }: IChangeActor,
  names: ReadonlyMap<string, string>,
): string {
  const name = kind === ChangeActorKind.member && id !== null ? names.get(id) : undefined;
  return name ?? changeWords.actors[kind];
}
