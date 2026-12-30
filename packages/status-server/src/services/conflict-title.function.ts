import type { IEmergencyConflict } from '@stainlex/status';

import { changeLogWords } from '../constants/change-log-words.constant.js';
import { conflictWords as words } from '../constants/conflict-words.constant.js';

/**
 * Says in a few words what a change was to do that did not fit.
 *
 * @param conflict - the change.
 * @returns the words, such as `The end of Database upgrade`.
 */
export function describeConflict({ file, thing }: IEmergencyConflict): string {
  if (file === null) {
    return words.unreadableTitle;
  }
  const ownName = 'name' in file.fields ? file.fields.name : null;
  return words.titles[file.action](ownName ?? thing?.name ?? changeLogWords.gone);
}
