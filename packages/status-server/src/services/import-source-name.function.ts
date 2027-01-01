import { importSourceMarks } from '../constants/import-source-marks.constant.js';
import { importSourceNames } from '../constants/import-source-names.constant.js';
import { importSourceWords } from '../constants/import-source-words.constant.js';
import type { ImportSource } from '../enums/import-source.enum.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

/**
 * Draws words that name a service as the place a page comes from, with its mark before the name where it may be shown (F50, tasks 1808
 * and 1910). The name always stands beside the mark, so a screen reader needs only the name. Words that
 * are the whole name, as Atlassian Statuspage, get the mark in front.
 *
 * @param source - the service.
 * @param text - the words. Of several mentions the last one gets the mark, since a page can have the name in its own.
 * @returns the words with the mark.
 */
export function renderSourceName(source: ImportSource, text: string): SafeHtml {
  const mark = importSourceMarks.get(source);
  if (mark === undefined) return safeHtml`${text}`;
  const isWholeName = text === importSourceWords[source].service.name;
  const name = isWholeName ? text : importSourceNames[source];
  const start = text.lastIndexOf(name);
  const rest = text.slice(start + name.length);
  return safeHtml`${text.slice(0, start)}<span class="statuspage-name">${mark}${name}</span>${rest}`;
}
