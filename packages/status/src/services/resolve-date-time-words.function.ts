import {
  dateTimeWordsByLanguage,
  englishDateTimeWords,
} from '../constants/date-time-words.constant.js';
import type { IDateTimeWords } from '../interfaces/i-date-time-words.js';

/**
 * Finds the words for a language (F50, look guide §8.1).
 *
 * @param language - a well-formed BCP 47 tag, such as `de-AT`.
 * @returns the words of that language, or the English ones while it has none.
 */
export function resolveDateTimeWords(language: string): IDateTimeWords {
  return dateTimeWordsByLanguage.get(new Intl.Locale(language).language) ?? englishDateTimeWords;
}
