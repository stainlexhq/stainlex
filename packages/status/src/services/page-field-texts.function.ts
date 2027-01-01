import type { IChangeText } from '../interfaces/i-change-text.js';
import type { PageFields } from '../interfaces/i-page-fields.js';
import { toChangeTexts } from './change-texts.function.js';

/**
 * Turns settings of the page into the texts the change log keeps.
 *
 * @param values - the new values, or the ones they replace.
 * @param changed - the change: only the fields it sets are taken.
 * @returns the fields as texts, each link on a line of its own.
 */
export function toFieldTexts(
  values: Partial<PageFields>,
  changed: Partial<PageFields> = values,
): IChangeText[] {
  const linkText = values.links?.map(({ label, url }) => `${label} ${url}`).join('\n') ?? '';
  return toChangeTexts(values, changed).map(({ name, text }) => ({
    name,
    text: name === 'links' ? linkText : text,
  }));
}
