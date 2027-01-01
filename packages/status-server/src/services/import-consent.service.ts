import type { ISubscriberConsent } from '@stainlex/status';

import { importConsentWords as words } from '../constants/import-consent-words.constant.js';
import { ImportSource } from '../enums/import-source.enum.js';
import type { IOwnerProof } from '../interfaces/i-owner-proof.js';
import { formatDay } from './format-day.function.js';

/** The proof as a row of a list has it. */
interface IRowProof {
  /** When the person agreed, in milliseconds since 1970; `null` when the row does not say. */
  confirmedAt: number | null;
  /** Where, or how; empty when the row does not say. */
  source: string;
  /** To which words; empty when the row does not say. */
  text: string;
}

/** What is known of when somebody came to the list at Instatus, in milliseconds since 1970. */
interface IInstatusTimes {
  /** Since when the list has them; `null` when it does not say. */
  listedAt: number | null;
  readAt: number;
}

/**
 * Says what shows that somebody from another list agreed (F50, design part 3 §13, D259). Its time is always the real one: by it a
 * restore tells whoever came back from whoever left.
 */
export class ImportConsentService {
  /**
   * Makes the proof of somebody who is subscribed at Statuspage.
   *
   * @param createdAt - when they came there, in milliseconds since 1970: Statuspage does not say when they confirmed.
   * @param isKept - whether they may have been added without being asked, and the team keeps them.
   * @returns the proof.
   */
  createStatuspageProof(createdAt: number, isKept: boolean): ISubscriberConsent {
    return {
      at: createdAt,
      text: isKept ? words.statuspageKept : words.statuspage,
      source: words.statuspageSource(formatDay(createdAt, 'UTC')),
    };
  }

  /**
   * Makes the proof of somebody who is confirmed at Instatus. It names the page there, by which whoever is missing later is told.
   *
   * @param times - when the list was read, and since when it has them. Instatus does not say when they agreed.
   * @param isKept - whether they may have been added without being asked, and the team keeps them.
   * @param importPageId - the id of the page there.
   * @returns the proof.
   */
  createInstatusProof(
    { listedAt, readAt }: IInstatusTimes,
    isKept: boolean,
    importPageId: string,
  ): ISubscriberConsent {
    const day = formatDay(readAt, 'UTC');
    return {
      at: readAt,
      text: isKept ? words.instatusKept(day) : words.instatus(day),
      source: words.instatusSource(day, listedAt === null ? null : formatDay(listedAt, 'UTC')),
      ...{ importSource: ImportSource.instatus, importPageId },
    };
  }

  /**
   * Notes where somebody comes from who is asked first. Their own yes takes its place.
   *
   * @param at - now, in milliseconds since 1970.
   * @param source - where they come from.
   * @returns what is kept until then.
   */
  createQuestion(at: number, source: string = words.listSource): ISubscriberConsent {
    return { at, text: words.notYet, source };
  }

  /**
   * Finds the proof for a row of a list: its own, and where it says nothing, what an owner said of the whole list.
   *
   * @param row - what the row says.
   * @param owner - what the owner said; `null` for nothing.
   * @returns the proof; `null` when there is none, so that the person has to be asked.
   */
  findProof(row: IRowProof, owner: IOwnerProof | null): ISubscriberConsent | null {
    const at = row.confirmedAt ?? owner?.confirmedAt;
    if (at === undefined) return null;
    if (row.source !== '') {
      return { at, text: row.text === '' ? words.noText : row.text, source: row.source };
    }
    return owner === null
      ? null
      : { at, text: owner.text, source: words.ownerSource(owner.ownerId) };
  }
}
