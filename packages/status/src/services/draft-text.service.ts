import { draftWords } from '../constants/draft-words.constant.js';
import type { IIncidentOpening } from '../interfaces/i-incident-opening.js';
import { joinNames } from './downtime-texts.function.js';
import { maximumNameLength } from './incident-check.function.js';

/** Writes what a draft says to readers, from a fixed sentence and the public names of the components (F50, design part 2 §6.5). */
export class DraftTextService {
  /**
   * Writes the title and the text of a draft.
   *
   * @param names - the components that fail, in the page's order.
   * @returns the title, cut where a component's name is too long for one, and the text.
   */
  describe(names: readonly string[]): Required<Pick<IIncidentOpening, 'name' | 'message'>> {
    const joinedNames = joinNames(names);
    return {
      name: cutTitle(draftWords.title(joinedNames)),
      message: draftWords.message(joinedNames),
    };
  }
}

/** @returns a title that fits, without half a character at its end. */
function cutTitle(title: string): string {
  if (title.length <= maximumNameLength) return title;
  const start = title.slice(0, maximumNameLength - 1);
  return `${start.replace(/[\uD800-\uDBFF]$/, '')}…`;
}
