import {
  ChangeActorKind,
  ChangeIdReusedException,
  EditedMeanwhileException,
  type IChangeActor,
  type IStatusReader,
  TargetMissingException,
} from '@stainlex/status';

import { changeWords } from '../constants/change-words.constant.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { IChangeSetback } from '../interfaces/i-change-setback.js';
import type { ISignedInMember } from '../interfaces/i-signed-in-member.js';

/** Says in words why a change was not saved, when the person can look and send it again (F50, design part 1 §4.2). */
export class ChangeSetbackService {
  /** @param reader - reads the names of the people. */
  constructor(private readonly reader: IStatusReader) {}

  /**
   * Turns what a write threw into what the screen says.
   *
   * @param error - what the write threw.
   * @param subject - what the person was changing, such as the component's name.
   * @param member - the person.
   * @returns the setback; rejects with 404 when the thing is gone, and with the error itself when it is no setback.
   */
  async describe(
    error: unknown,
    subject: string,
    member: ISignedInMember,
  ): Promise<IChangeSetback> {
    if (error instanceof ChangeIdReusedException) {
      const { sentTwiceTitle: title, sentTwiceText: text } = changeWords;
      return { title, text, untouchedFields: new Set() };
    }
    if (error instanceof TargetMissingException) {
      const { goneTitle: title, goneText: text } = changeWords;
      throw new RequestRefusedException(404, new Map(), { title, text });
    }
    if (!(error instanceof EditedMeanwhileException)) {
      throw error;
    }
    if (error.isPageBusy) {
      const { busyTitle: title, busyText: text } = changeWords;
      return { title, text, untouchedFields: new Set() };
    }
    return {
      title: await this.describeMakers(error, subject, member),
      text: changeWords.bothBelow,
      untouchedFields: this.listUntouched(error),
    };
  }

  /** @returns who changed the thing in the meantime, in one sentence. */
  private async describeMakers(
    { changesMeanwhile }: EditedMeanwhileException,
    subject: string,
    member: ISignedInMember,
  ): Promise<string> {
    const others = changesMeanwhile.map(({ actor }) => actor).filter(({ id }) => id !== member.id);
    if (changesMeanwhile.length === 0) {
      return changeWords.changedBySomething(subject);
    }
    if (others.length === 0) {
      return changeWords.changedByYou(subject);
    }
    const names = new Set(await Promise.all(others.map((actor) => this.readName(actor))));
    return changeWords.changedByOthers([...names].join(' and '), subject);
  }

  /** @returns the person's name, or what kind of thing made the change. */
  private async readName({ kind, id }: IChangeActor): Promise<string> {
    if (kind !== ChangeActorKind.member || id === null) {
      return changeWords.actors[kind];
    }
    const [person] = await this.reader.readAll<Pick<ISignedInMember, 'name'>>({
      sql: 'SELECT name FROM member WHERE id = ?1',
      values: [id],
    });
    return person?.name ?? changeWords.actors[kind];
  }

  /** @returns the fields that were sent as they stood before the first change in between. */
  private listUntouched({ ownTexts, changesMeanwhile }: EditedMeanwhileException): Set<string> {
    const replacedTexts = changesMeanwhile.flatMap((change) => change.replacedTexts);
    const untouched = ownTexts.filter(({ name, text }) => {
      const seen = replacedTexts.find((replaced) => replaced.name === name);
      return seen?.text === text;
    });
    return new Set(untouched.map(({ name }) => name));
  }
}
