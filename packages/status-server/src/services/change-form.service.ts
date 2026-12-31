import {
  ChangeActorKind,
  createStatusId,
  type IContentRequest,
  newStatusIdPattern,
} from '@stainlex/status';
import type { IRandom } from '@stainlex/writer-kit';

import type { IAdminPage } from '../interfaces/i-admin-page.js';
import type { ISignedInMember } from '../interfaces/i-signed-in-member.js';
import { requireText } from './sent-form.function.js';

/**
 * What every form that changes the page carries (F50, design part 1 §4.2): the id of the change, so that a form sent twice
 * counts once, and the revision the person was looking at, so that nobody undoes what they have not seen.
 */
export class ChangeFormService {
  /** @param random - for the ids of the changes. */
  constructor(private readonly random: IRandom) {}

  /**
   * Makes the hidden fields of a form.
   *
   * @param page - the page as the screen shows it.
   * @param others - more fields of this form, such as which one it is.
   * @returns the fields by name.
   */
  createFields(
    page: IAdminPage,
    others: Readonly<Record<string, string>> = {},
  ): ReadonlyMap<string, string> {
    return new Map([
      ['changeId', createStatusId(this.random)],
      ['seenRevision', String(page.revision)],
      ...Object.entries(others),
    ]);
  }

  /**
   * Reads them back.
   *
   * @param form - the form as sent.
   * @param page - the page.
   * @param member - who sent it.
   * @param part - what was pressed, where one form has a button for each of its rows: each is a change of its own.
   * @returns who asks for the change, and what they were looking at.
   * @throws {RequestRefusedException} 400 when the form is not one of ours.
   */
  readRequest(
    form: FormData,
    page: IAdminPage,
    member: ISignedInMember,
    part = '',
  ): IContentRequest {
    const changeId = requireText(form, 'changeId', newStatusIdPattern);
    return {
      change: {
        id: part === '' ? changeId : `${changeId}-${part}`,
        pageId: page.id,
        actor: { kind: ChangeActorKind.member, id: member.id },
      },
      seenRevision: Number(requireText(form, 'seenRevision', /^\d{1,15}$/)),
    };
  }
}
