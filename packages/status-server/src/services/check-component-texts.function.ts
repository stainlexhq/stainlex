import { componentTextLimits } from '../constants/component-text-limits.constant.js';
import { componentWords } from '../constants/component-words.constant.js';

const { errors: errorWords } = componentWords;

/**
 * Checks the name and the description of a component or a group.
 *
 * @param name - the name, without spaces around it.
 * @param description - the description; empty for none.
 * @returns what is wrong, by the name of the field.
 */
export function checkComponentTexts(name: string, description = ''): ReadonlyMap<string, string> {
  const errors = new Map<string, string>();
  if (name === '') {
    errors.set('name', errorWords.nameMissing);
  }
  if (name.length > componentTextLimits.name) {
    errors.set('name', errorWords.nameTooLong);
  }
  if (description.length > componentTextLimits.description) {
    errors.set('description', errorWords.descriptionTooLong);
  }
  return errors;
}
